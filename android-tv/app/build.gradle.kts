plugins {
    id("com.android.application")
}

val appVersionCode = (System.getenv("KINO_APP_VERSION_CODE")?.toIntOrNull()) ?: 2
val appVersionName = System.getenv("KINO_APP_VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "2.0"
val keystorePath = System.getenv("KINO_KEYSTORE")?.takeIf { it.isNotBlank() }

android {
    namespace = "app.kino.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.kino.tv"
        minSdk = 23          // Android / Android TV 6 and later
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (keystorePath != null && file(keystorePath).exists()) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("KINO_KEYSTORE_PASSWORD") ?: "kinokino"
                keyAlias = System.getenv("KINO_KEY_ALIAS") ?: "kino"
                keyPassword = System.getenv("KINO_KEY_PASSWORD") ?: (System.getenv("KINO_KEYSTORE_PASSWORD") ?: "kinokino")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    val media3Version = "1.5.1"
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:$media3Version")
    implementation("androidx.media3:media3-ui:$media3Version")
    implementation("androidx.mediarouter:mediarouter:1.7.0")
    implementation("com.google.android.gms:play-services-cast-framework:21.5.0")
}
