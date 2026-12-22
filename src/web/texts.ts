import { paragraphsOf } from "../shared/text.ts";
import { fail, h, icon, iconButton, plural, refocus } from "./dom.ts";
import { isZip, unzip } from "./zip.ts";

/** A text Speak reads into its own file. */
export type Script = { name: string; from: string | null; text: string };

const textFile = /\.(txt|text|md|markdown)$/i;

/** Speak's list of texts, from text files, zips of them, or typed one after another. */
export class Texts {
  entries: Script[] = [];
  private typing = false;
  private typed = 0;
  private readonly list = h("div", "texts");
  private readonly tail = h("div", "add");
  private readonly input = h("input");

  constructor(
    editor: HTMLElement,
    private readonly textarea: HTMLTextAreaElement,
    opener: HTMLButtonElement,
    private readonly changed: () => void,
  ) {
    editor.prepend(this.list);
    textarea.after(this.tail);
    this.input.type = "file";
    this.input.multiple = true;
    this.input.accept = ".txt,.text,.md,.markdown,text/plain,text/markdown,.zip,application/zip";
    this.input.hidden = true;
    this.input.onchange = () => {
      const files = [...(this.input.files ?? [])];
      this.input.value = "";
      if (files.length) void this.add(files);
    };
    editor.append(this.input);
    opener.onclick = () => this.input.click();
    editor.ondragover = (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      editor.classList.add("over");
    };
    editor.ondragleave = (event) => {
      if (!editor.contains(event.relatedTarget as Node | null)) editor.classList.remove("over");
    };
    editor.ondrop = (event) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return;
      event.preventDefault();
      editor.classList.remove("over");
      void this.add(files);
    };
    this.render();
  }

  /** Whether the texts show as a list, rather than in the text box. */
  get listed() {
    return this.entries.length > 0;
  }

  /** How many files Speak makes, counting a text still being typed into the list. */
  get count() {
    return this.entries.length + (this.typing && this.textarea.value.trim() ? 1 : 0);
  }

  /** Puts a text still being typed into the list, so Speak reads it too. */
  commit() {
    if (!this.typing || !this.textarea.value.trim()) return;
    this.entries.push(this.typedText(this.textarea.value));
    this.textarea.value = "";
    this.typing = false;
    this.render();
  }

  async add(files: File[]) {
    const found: { name: string; from: string | null; blob: Blob }[] = [];
    const notes: string[] = [];
    for (const file of files) {
      if (!isZip(file)) {
        found.push({ name: file.name, from: null, blob: file });
        continue;
      }
      try {
        for (const packed of await unzip(file)) found.push({ ...packed, from: file.name });
      } catch (error) {
        notes.push(`${file.name} ${(error as Error).message}.`);
      }
    }
    const skipped: string[] = [];
    const added: Script[] = [];
    for (const { name, from, blob } of found) {
      const text = textFile.test(name) || blob.type.startsWith("text/") ? (await blob.text()).trim() : "";
      if (text) added.push({ name, from, text });
      else skipped.push(name);
    }
    if (skipped.length === 1) notes.push(`${skipped[0]} has no text this app can read.`);
    else if (skipped.length) notes.push(`Skipped ${skipped.length} files with no text: ${skipped.join(", ")}`);
    // One notice for every file left out, so a later one doesn't hide an earlier one.
    if (notes.length) fail(notes.join(" "));
    if (!added.length) return;
    // What was typed before the files came stays, as a text before them.
    if ((!this.listed || this.typing) && this.textarea.value.trim()) this.entries.push(this.typedText(this.textarea.value));
    this.entries.push(...added);
    this.textarea.value = "";
    this.typing = false;
    this.render();
    this.changed();
  }

  private typedText(text: string): Script {
    this.typed++;
    return { name: this.typed === 1 ? "Typed text" : `Typed text ${this.typed}`, from: null, text: text.trim() };
  }

  private remove(entry: Script) {
    this.entries = this.entries.filter((each) => each !== entry);
    this.render();
    this.changed();
  }

  render() {
    const listed = this.listed;
    this.list.hidden = !listed;
    this.tail.hidden = !listed;
    this.textarea.hidden = listed && !this.typing;
    if (!listed) return;
    const paragraphs = this.entries.reduce((sum, entry) => sum + paragraphsOf(entry.text).length, 0);
    this.list.replaceChildren(
      h(
        "div",
        "label",
        h("span", "", "Texts"),
        h("span", "", `${plural(this.entries.length, "text", "texts")} · ${plural(paragraphs, "paragraph", "paragraphs")}`),
      ),
      h("div", "rows", ...this.entries.map((entry) => this.row(entry))),
    );
    if (this.typing) {
      const keep = h("button", "button", icon("plus"), "Add to list");
      keep.type = "button";
      keep.disabled = !this.textarea.value.trim();
      keep.onclick = () => {
        this.entries.push(this.typedText(this.textarea.value));
        this.textarea.value = "";
        this.typing = false;
        this.render();
        this.changed();
        refocus(this.tail, 0);
      };
      const cancel = h("button", "text-button", "Cancel");
      cancel.type = "button";
      cancel.onclick = () => {
        this.textarea.value = "";
        this.typing = false;
        this.render();
        this.changed();
      };
      this.tail.replaceChildren(keep, cancel);
      return;
    }
    const files = h("button", "button", icon("upload"), "Add text files");
    files.type = "button";
    files.onclick = () => this.input.click();
    const another = h("button", "button", icon("plus"), "Type another");
    another.type = "button";
    another.onclick = () => {
      this.typing = true;
      this.render();
      this.changed();
      this.textarea.focus();
    };
    this.tail.replaceChildren(files, another, h("span", "hint", "or drop text files or a zip"));
  }

  private row(entry: Script) {
    const remove = iconButton("close", `Remove ${entry.name}`);
    remove.onclick = () => {
      const index = this.entries.indexOf(entry);
      this.remove(entry);
      if (this.listed) refocus(this.list, index);
      else this.textarea.focus();
    };
    const first = entry.text.split(/\r?\n/)[0] ?? "";
    const what = h("span", "what", h("span", "", entry.name), h("small", "", first));
    const from = entry.from ? [h("span", "from", entry.from)] : [];
    const count = plural(paragraphsOf(entry.text).length, "paragraph", "paragraphs");
    return h("div", "row text", h("span", "doc", icon("text")), what, ...from, h("span", "time", count), remove);
  }
}
