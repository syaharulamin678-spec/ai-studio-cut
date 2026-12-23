package __PACKAGE__;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

@CapacitorPlugin(name = "CutProGooglePlugin")
public class CutProGooglePlugin extends Plugin {

    private static final String DEFAULT_WEB_CLIENT_ID =
            "274783332217-m35mjo0drlhrqpcb6l28qf4u294nk4d1.apps.googleusercontent.com";

    private GoogleSignInClient buildGoogleSignInClient(String requestedClientId) {
        String webClientId = (requestedClientId != null && !requestedClientId.trim().isEmpty())
                ? requestedClientId.trim()
                : DEFAULT_WEB_CLIENT_ID;

        GoogleSignInOptions.Builder optionsBuilder =
                new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                        .requestEmail()
                        .requestProfile()
                        .requestIdToken(webClientId);

        return GoogleSignIn.getClient(getActivity(), optionsBuilder.build());
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity Android tidak tersedia");
            return;
        }

        String webClientId = call.getString("webClientId", DEFAULT_WEB_CLIENT_ID);
        if (webClientId == null || webClientId.trim().isEmpty()) {
            webClientId = DEFAULT_WEB_CLIENT_ID;
        }

        GoogleSignInClient signInClient = buildGoogleSignInClient(webClientId);
        Intent signInIntent = signInClient.getSignInIntent();
        startActivityForResult(call, signInIntent, "handleGoogleSignInResult");
    }

    @ActivityCallback
    private void handleGoogleSignInResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        int resultCode = result.getResultCode();
        if (resultCode == Activity.RESULT_CANCELED) {
            Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
            Exception err = task.getException();
            if (err instanceof ApiException) {
                ApiException apiErr = (ApiException) err;
                call.reject("Login Google dibatalkan (resultCode=" + resultCode + ", status=" + apiErr.getStatusCode() + "): " + apiErr.getMessage());
                return;
            }
            call.reject("Login Google dibatalkan (resultCode=" + resultCode + ")");
            return;
        }

        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
        try {
            GoogleSignInAccount account = task.getResult(ApiException.class);
            String idToken = (account != null) ? account.getIdToken() : null;

            if (idToken == null || idToken.trim().isEmpty()) {
                call.reject("idToken Google kosong; pastikan SHA-1 keystore sudah ditambahkan di Firebase Console");
                return;
            }

            JSObject payload = new JSObject();
            payload.put("idToken", idToken);
            payload.put("email", account.getEmail());
            payload.put("displayName", account.getDisplayName());
            call.resolve(payload);
        } catch (ApiException e) {
            call.reject("Login Google gagal (resultCode=" + resultCode + ", status=" + e.getStatusCode() + "): " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        GoogleSignInClient signInClient = buildGoogleSignInClient(DEFAULT_WEB_CLIENT_ID);
        signInClient.signOut().addOnCompleteListener(task -> call.resolve());
    }
}
