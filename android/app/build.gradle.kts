import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

val version = (JsonSlurper().parse(rootDir.resolve("../package.json")) as Map<*, *>)["version"] as String
// scripts/bundle-android.ts writes the page, the texts and VoxCPM2's command here before it builds.
val generated = layout.buildDirectory.dir("generated/bundle").get().asFile

android {
    namespace = "io.github.muhamadajiw.simpleaudioconverter"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.muhamadajiw.simpleaudioconverter"
        minSdk = 29
        targetSdk = 36
        // 1.2.3 is 10203, so each release installs over the one before.
        versionCode = version.split(".").map(String::toInt).let { (major, minor, patch) -> major * 10000 + minor * 100 + patch }
        versionName = version
        ndk { abiFilters += "arm64-v8a" }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    sourceSets["main"].assets.srcDir(generated.resolve("assets"))
    sourceSets["main"].jniLibs.srcDir(generated.resolve("jniLibs"))

    // VoxCPM2's command runs from the extracted native library folder, the one place Android lets an app run a program.
    packaging { jniLibs.useLegacyPackaging = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.31.1")
}

kotlin {
    compilerOptions { allWarningsAsErrors.set(true) }
}
