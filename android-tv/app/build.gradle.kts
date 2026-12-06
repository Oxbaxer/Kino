plugins {
    id("com.android.application")
}

android {
    namespace = "app.kino.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.kino.tv"
        minSdk = 23          // Android TV 6 and later
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
