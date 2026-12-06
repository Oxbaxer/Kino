// Kino for Android TV / Google TV: a full-screen window onto the Kino interface served by the
// user's own server, driven with the remote. Build: see android-tv/README.md.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "KinoTV"
include(":app")
