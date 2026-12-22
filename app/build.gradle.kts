plugins {
    id("com.android.application")
}

android {
    namespace = "com.khaos.maiachess"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.khaos.maiachess"
        minSdk = 26
        targetSdk = 36
        // номер сборки из GitHub Actions: видно, какая версия стоит на телефоне
        // +11: в этом репозитории счётчик запусков начат заново, а на телефоне уже стоит сборка 11
        val build = System.getenv("GITHUB_RUN_NUMBER")?.toInt()?.plus(11) ?: 2
        versionCode = build
        versionName = "2.0.$build"
        // только 64-битные телефоны, чтобы не раздувать APK; CI добавляет x86_64 для эмулятора
        ndk { abiFilters += (project.findProperty("abis") as String? ?: "arm64-v8a").split(",") }
    }

    signingConfigs {
        // постоянный отладочный ключ: новые сборки ставятся поверх старых
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    androidResources {
        noCompress += "onnx"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.28.0")
}
