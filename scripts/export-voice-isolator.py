"""Exports Inworld Voice Isolator v1 (offline) to ONNX.

The graph maps one chunk's STFT to the complex correction the model adds:
  spec [1, 1025, frames, 2] (real, imag of torch.stft, n_fft 2048, hop 480,
  periodic Hann, center, reflect pad) -> correction [1, 1025, frames, 2].
voice = mix + istft(correction); background = -istft(correction).
The Mamba recurrence is exported as an ONNX Scan over frames.

usage: python -I scripts/export-voice-isolator.py <denoiser.safetensors> <out.onnx>
"""

import sys

import onnx
from onnx import TensorProto, helper
import torch

from inworld.voice_isolation import isolator
from inworld.voice_isolation import model as modeling

DOMAIN = "inworld.export"


class _Recurrence(torch.autograd.Function):
    """h_t = exp(delta_t a) h_{t-1} + delta_t u_t b_t; out_t = c_t . h_t."""

    @staticmethod
    def forward(ctx, u, delta, a, b, c):
        batch, frames, channels = u.shape
        h = u.new_zeros(batch, channels, a.shape[-1])
        out = []
        for t in range(frames):
            h = torch.exp(delta[:, t, :, None] * a) * h + (
                delta[:, t] * u[:, t])[..., None] * b[:, t, None, :]
            out.append((h * c[:, t, None, :]).sum(-1))
        return torch.stack(out, 1)

    @staticmethod
    def symbolic(g, u, delta, a, b, c):
        return g.op(f"{DOMAIN}::Recurrence", u, delta, a, b, c)


def export_scan(u, delta, a, b, c, d, z=None, state=None):
    assert state is None
    u, delta, b, c = (t.float() for t in (u, delta, b, c))
    y = _Recurrence.apply(u, delta, a.float(), b, c) + u * d.float()
    if z is not None:
        y = y * torch.nn.functional.silu(z.float())
    return y, None


class Correction(torch.nn.Module):
    """The offline network from spectrum to correction, in real arithmetic."""

    def __init__(self, net: modeling.VoiceIsolatorNetwork):
        super().__init__()
        self.net = net

    def forward(self, spec: torch.Tensor) -> torch.Tensor:
        net = self.net
        components = spec.permute(0, 2, 1, 3)
        features = torch.stack([
            encoder(components[:, :, start:end].flatten(2))
            for (start, end), encoder in zip(net.edges, net.encoders)
        ], dim=1)
        features = features + net.band_embedding[None, :, None]
        for block in net.blocks:
            features = block(features, False)
        raw = net.denoise_decoder(features)
        sr, si = spec[..., 0], spec[..., 1]
        mask = 2 * torch.tanh(raw[..., :2])
        mr, mi = mask[..., 0], mask[..., 1]
        comps = torch.tanh(raw[..., 2:])
        norm = torch.linalg.vector_norm(comps, dim=-1, keepdim=True).clamp(min=1)
        magnitude = torch.sqrt(sr * sr + si * si)
        residual = comps / norm * (net.config.correction_bound * magnitude[..., None])
        return torch.stack((sr * mr - si * mi + residual[..., 0],
                            sr * mi + si * mr + residual[..., 1]), dim=-1)


def scan_body() -> onnx.GraphProto:
    f = TensorProto.FLOAT
    nodes = [
        helper.make_node("Unsqueeze", ["delta_t", "ax_last"], ["delta_e"]),
        helper.make_node("Mul", ["delta_e", "a_outer"], ["da"]),
        helper.make_node("Exp", ["da"], ["decay"]),
        helper.make_node("Mul", ["delta_t", "u_t"], ["du"]),
        helper.make_node("Unsqueeze", ["du", "ax_last"], ["du_e"]),
        helper.make_node("Unsqueeze", ["b_t", "ax_one"], ["b_e"]),
        helper.make_node("Mul", ["du_e", "b_e"], ["drive"]),
        helper.make_node("Mul", ["decay", "h_in"], ["kept"]),
        helper.make_node("Add", ["kept", "drive"], ["h_out"]),
        helper.make_node("Unsqueeze", ["c_t", "ax_one"], ["c_e"]),
        helper.make_node("Mul", ["h_out", "c_e"], ["hc"]),
        helper.make_node("ReduceSum", ["hc", "ax_last"], ["y_t"], keepdims=0),
    ]
    return helper.make_graph(
        nodes, "recurrence_step",
        [helper.make_tensor_value_info("h_in", f, None),
         helper.make_tensor_value_info("u_t", f, None),
         helper.make_tensor_value_info("delta_t", f, None),
         helper.make_tensor_value_info("b_t", f, None),
         helper.make_tensor_value_info("c_t", f, None)],
        [helper.make_tensor_value_info("h_out", f, None),
         helper.make_tensor_value_info("y_t", f, None)],
        initializer=[
            helper.make_tensor("ax_last", TensorProto.INT64, [1], [-1]),
            helper.make_tensor("ax_one", TensorProto.INT64, [1], [1]),
        ])


def replace_recurrences(model: onnx.ModelProto) -> int:
    """Swaps each placeholder for zeros(h0) then Scan over axis 1 of u, delta, b, c."""
    graph = model.graph
    nodes = list(graph.node)
    del graph.node[:]
    count = 0
    for node in nodes:
        if node.domain != DOMAIN:
            graph.node.append(node)
            continue
        u, delta, a, b, c = node.input
        p = f"rec{count}"
        body = scan_body()
        # the body reads ``a`` from the outer scope under this name
        for n in body.node:
            n.input[:] = [a if x == "a_outer" else x for x in n.input]
        graph.node.extend([
            helper.make_node("Shape", [u], [f"{p}_us"], start=0, end=1),
            helper.make_node("Shape", [a], [f"{p}_as"]),
            helper.make_node("Concat", [f"{p}_us", f"{p}_as"], [f"{p}_hs"], axis=0),
            helper.make_node("ConstantOfShape", [f"{p}_hs"], [f"{p}_h0"],
                             value=helper.make_tensor("v", TensorProto.FLOAT, [1], [0.0])),
            helper.make_node("Scan", [f"{p}_h0", u, delta, b, c], [f"{p}_h", node.output[0]],
                             num_scan_inputs=4, body=body,
                             scan_input_axes=[1, 1, 1, 1], scan_output_axes=[1]),
        ])
        count += 1
    return count


def main(checkpoint: str, out: str) -> None:
    net = isolator.load_model(checkpoint)
    modeling.scan.selective_scan = export_scan
    wrapper = Correction(net).eval()
    frames = 41
    spec = torch.randn(1, 1025, frames, 2)
    tmp = out + ".raw.onnx"
    with torch.no_grad():
        torch.onnx.export(wrapper, (spec,), tmp, dynamo=False, opset_version=17,
                          input_names=["spec"], output_names=["correction"],
                          dynamic_axes={"spec": {2: "frames"}, "correction": {2: "frames"}},
                          custom_opsets={DOMAIN: 1})
    model = onnx.load(tmp)
    n = replace_recurrences(model)
    kept = [o for o in model.opset_import if o.domain != DOMAIN]
    del model.opset_import[:]
    model.opset_import.extend(kept)
    onnx.checker.check_model(model)
    onnx.save(model, out)
    print("replaced", n, "recurrences;", len(model.graph.node), "nodes")


if __name__ == "__main__":
    main(*sys.argv[1:])
