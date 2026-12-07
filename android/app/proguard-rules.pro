# Keep JavascriptInterface methods
-keepclassmembers class com.installow.bunnyguard.MainActivity$WebAppBridge {
    @android.webkit.JavascriptInterface <methods>;
}
