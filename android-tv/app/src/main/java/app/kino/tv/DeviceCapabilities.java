package app.kino.tv;

import android.content.Context;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.os.Build;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.exoplayer.audio.AudioCapabilities;

import org.json.JSONObject;

/**
 * Probes the device's actual MediaCodec decoders so Kino only asks Jellyfin for Direct Play codecs
 * this phone or TV genuinely decodes (preventing silent MKVs with AC-3 / E-AC-3 on Android phones).
 */
final class DeviceCapabilities {

    private DeviceCapabilities() {}

    static JSONObject probe(Context context, boolean tvMode) {
        boolean hevc = hasDecoder("video/hevc");
        boolean vp9 = hasDecoder("video/x-vnd.on2.vp9");
        boolean av1 = hasDecoder("video/av01");
        // Most Android phones lack AC-3 / E-AC-3 MediaCodec decoders; even on TVs, only advertise
        // them when an actual decoder is registered on the device.
        boolean ac3 = hasDecoder("audio/ac3");
        boolean eac3 = hasDecoder("audio/eac3") || hasDecoder("audio/eac3-joc");
        boolean hdr = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N;

        JSONObject caps = new JSONObject();
        try {
            caps.put("tv", tvMode);
            caps.put("hevc", hevc);
            caps.put("vp9", vp9);
            caps.put("av1", av1);
            caps.put("ac3", ac3);
            caps.put("eac3", eac3);
            caps.put("hdr", hdr);
            caps.put("maxAudioChannels", (tvMode && (ac3 || eac3)) ? 6 : 2);
            caps.put("passthrough", passthrough(context));
        } catch (Exception ignored) { /* ignore */ }
        return caps;
    }

    /**
     * What the TV, or an amplifier behind it, accepts untouched over HDMI: ExoPlayer then sends these formats as
     * they are (Dolby Atmos and lossless audio included), even when the box has no decoder for them. Asked with
     * Media3's own AudioCapabilities, so it matches what the player will do. Probed again at each playback: the TV
     * or amplifier may have been switched on or changed since the app started.
     */
    static JSONObject passthrough(Context context) {
        JSONObject out = new JSONObject();
        try {
            AudioCapabilities audio = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null);
            out.put("ac3", audio.supportsEncoding(C.ENCODING_AC3));
            out.put("eac3", audio.supportsEncoding(C.ENCODING_E_AC3));
            out.put("eac3joc", audio.supportsEncoding(C.ENCODING_E_AC3_JOC));
            out.put("truehd", audio.supportsEncoding(C.ENCODING_DOLBY_TRUEHD));
            out.put("dts", audio.supportsEncoding(C.ENCODING_DTS));
            out.put("dtshd", audio.supportsEncoding(C.ENCODING_DTS_HD));
            out.put("channels", audio.getMaxChannelCount());
        } catch (Exception ignored) { /* nothing reported: formats are converted as before */ }
        return out;
    }

    private static boolean hasDecoder(String mimeType) {
        try {
            MediaCodecList list = new MediaCodecList(MediaCodecList.REGULAR_CODECS);
            for (MediaCodecInfo info : list.getCodecInfos()) {
                if (info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if (type.equalsIgnoreCase(mimeType)) return true;
                }
            }
        } catch (Exception ignored) { /* conservative fallback: false */ }
        return false;
    }
}
