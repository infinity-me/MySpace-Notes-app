// Modular native Android Kotlin templates for MySpace:
// 1. Native off-UI-thread PBKDF2-HMAC-SHA256 Crypto (fast PIN verification)
// 2. Native Android Biometric hardware/enrollment detector (Fingerprint vs Face vs Multi-modal)
// 3. WorkManager optional background Cloud Sync scheduler + CoroutineWorker
// 4. Genuine Android AutofillService + Keystore AES-GCM Store + Biometric Auth Activity

function generateCryptoModuleKt() {
  return `package com.vellum.app.security

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class MySpaceCryptoModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

  override fun getName(): String = "MySpaceCrypto"

  override fun invalidate() {
    scope.cancel()
    super.invalidate()
  }

  @ReactMethod
  fun pbkdf2Sha256(pin: String, saltB64: String, iterations: Int, promise: Promise) {
    scope.launch {
      val chars = pin.toCharArray()
      val spec = try {
        val salt = Base64.decode(saltB64, Base64.DEFAULT)
        PBEKeySpec(chars, salt, iterations.coerceAtLeast(1), 256)
      } catch (e: Exception) {
        chars.fill('\\u0000')
        promise.reject("CRYPTO_ERR", "Verification failed", e)
        return@launch
      }
      try {
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val derived = factory.generateSecret(spec).encoded
        val b64 = Base64.encodeToString(derived, Base64.NO_WRAP)
        derived.fill(0)
        promise.resolve(b64)
      } catch (e: Exception) {
        promise.reject("CRYPTO_ERR", "Verification failed", e)
      } finally {
        chars.fill('\\u0000')
        spec.clearPassword()
      }
    }
  }
}
`;
}

function generateBiometricDeviceModuleKt() {
  return `package com.vellum.app.security

import android.content.pm.PackageManager
import android.os.Build
import androidx.biometric.BiometricManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class MySpaceBiometricDeviceModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "MySpaceBiometricDevice"

  @ReactMethod
  fun detectBiometrics(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val hasFingerprintFeature = pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)
      var fpHw = hasFingerprintFeature
      var fpEnrolled = false

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        try {
          val fm = reactContext.getSystemService("fingerprint")
          if (fm != null) {
            val hw = (fm.javaClass.getMethod("isHardwareDetected").invoke(fm) as? Boolean) == true
            val enr = (fm.javaClass.getMethod("hasEnrolledFingerprints").invoke(fm) as? Boolean) == true
            fpHw = fpHw || hw
            fpEnrolled = enr
          }
        } catch (_: Throwable) {
        }
      }

      val hasFaceFeature =
        pm.hasSystemFeature("android.hardware.biometrics.face") ||
        pm.hasSystemFeature("com.samsung.android.bio.face")
      val hasIrisFeature = pm.hasSystemFeature("android.hardware.biometrics.iris")

      val bm = BiometricManager.from(reactContext)
      val strongStatus = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
      val weakStatus = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)

      val strongEnrolled = strongStatus == BiometricManager.BIOMETRIC_SUCCESS
      val weakEnrolled = weakStatus == BiometricManager.BIOMETRIC_SUCCESS
      if (!fpEnrolled && hasFingerprintFeature && strongEnrolled) {
        fpEnrolled = true
      }
      val anyAvailable =
        fpHw ||
        hasFaceFeature ||
        hasIrisFeature ||
        (weakStatus != BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE &&
          strongStatus != BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE)
      val anyEnrolled = fpEnrolled || strongEnrolled || weakEnrolled

      // On Android 12+ (API 31), compare system OS modality strings between BIOMETRIC_STRONG and BIOMETRIC_WEAK
      var osStrongLabel: String? = null
      var osWeakLabel: String? = null
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        try {
          val sysBm = reactContext.getSystemService(android.hardware.biometrics.BiometricManager::class.java)
          osStrongLabel = sysBm?.getStrings(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG)?.settingName?.toString()
          osWeakLabel = sysBm?.getStrings(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_WEAK)?.settingName?.toString()
        } catch (_: Throwable) {
        }
      }

      val weakLower = (osWeakLabel ?: "").lowercase()
      val strongLower = (osStrongLabel ?: "").lowercase()
      val bothDiffModalities = osStrongLabel != null && osWeakLabel != null && osStrongLabel != osWeakLabel
      val strongEqualsWeak = osStrongLabel != null && osWeakLabel != null && osStrongLabel == osWeakLabel

      val (method, label) = when {
        !anyAvailable || !anyEnrolled -> "none" to "Biometrics"
        !fpEnrolled && (hasFaceFeature || weakEnrolled) && !strongEnrolled -> "face" to "Face Unlock"
        weakLower.contains("face") && !weakLower.contains("fingerprint") && !fpEnrolled -> "face" to "Face Unlock"
        fpEnrolled && strongEqualsWeak && (strongLower.contains("fingerprint") || !hasFaceFeature) -> "fingerprint" to "Fingerprint Unlock"
        fpEnrolled && bothDiffModalities -> "biometric" to "Biometric Unlock"
        fpEnrolled && !hasFaceFeature -> "fingerprint" to "Fingerprint Unlock"
        fpEnrolled && hasFaceFeature -> "biometric" to "Biometric Unlock"
        hasFaceFeature -> "face" to "Face Unlock"
        fpHw -> "fingerprint" to "Fingerprint Unlock"
        else -> "biometric" to "Biometric Unlock"
      }

      val map = Arguments.createMap().apply {
        putBoolean("available", anyAvailable)
        putBoolean("enrolled", anyEnrolled)
        putBoolean("hasFingerprintHardware", fpHw)
        putBoolean("fingerprintEnrolled", fpEnrolled)
        putBoolean("hasFaceHardware", hasFaceFeature)
        putBoolean("hasIrisHardware", hasIrisFeature)
        putBoolean("strongEnrolled", strongEnrolled)
        putBoolean("weakEnrolled", weakEnrolled)
        putString("method", method)
        putString("label", label)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("BIO_DETECT_ERR", "Unable to detect biometric hardware", e)
    }
  }
}
`;
}

function generateAutofillStoreKt() {
  return `package com.vellum.app.autofill

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class AutofillEntry(
  val id: String,
  val title: String,
  val domain: String,
  val packageName: String,
  val appName: String = "",
  val isWebsite: Boolean = true,
  val username: String,
  val passwordEnc: String,
  val updatedAt: Long
)

object MySpaceAutofillStore {
  private const val PREFS = "myspace_autofill_store_v1"
  private const val KEY_ENTRIES = "entries_json"
  private const val KEY_PENDING = "pending_saves_json"
  private const val KEY_ALIAS = "myspace_autofill_ks_key_v1"

  private val BROWSER_PACKAGES = setOf(
    "com.android.chrome",
    "com.chrome.beta",
    "com.chrome.dev",
    "com.chrome.canary",
    "com.sec.android.app.sbrowser",
    "com.sec.android.app.sbrowser.beta",
    "org.mozilla.firefox",
    "org.mozilla.firefox_beta",
    "org.mozilla.fenix",
    "org.mozilla.focus",
    "com.microsoft.emmx",
    "com.microsoft.emmx.beta",
    "com.brave.browser",
    "com.brave.browser_beta",
    "com.opera.browser",
    "com.opera.mini.native",
    "com.opera.gx",
    "com.duckduckgo.mobile.android",
    "com.kiwibrowser.browser",
    "com.vivaldi.browser",
    "com.ucmobile.intl",
    "com.android.browser"
  )

  private val GENERIC_PKG_SEGMENTS = setOf(
    "com", "org", "net", "io", "in", "co", "uk", "de", "app", "android",
    "mobile", "client", "release", "debug", "lite", "pro", "free", "ui"
  )

  fun isKnownBrowser(packageName: String): Boolean {
    val pkg = packageName.trim().lowercase()
    return pkg in BROWSER_PACKAGES ||
      pkg.startsWith("org.mozilla.") ||
      pkg.startsWith("com.chrome.") ||
      pkg.contains("browser")
  }

  private fun getOrCreateKey(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
    if (existing != null) return existing
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      KEY_ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    gen.init(spec)
    return gen.generateKey()
  }

  fun encryptSecret(plain: String): String {
    if (plain.isEmpty()) return ""
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
    val iv = cipher.iv
    val sealed = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
    return "${'$'}{Base64.encodeToString(iv, Base64.NO_WRAP)}.${'$'}{Base64.encodeToString(sealed, Base64.NO_WRAP)}"
  }

  fun decryptSecret(envelope: String): String {
    if (envelope.isEmpty()) return ""
    val parts = envelope.split(".")
    if (parts.size != 2) return ""
    val iv = Base64.decode(parts[0], Base64.NO_WRAP)
    val sealed = Base64.decode(parts[1], Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
    return String(cipher.doFinal(sealed), Charsets.UTF_8)
  }

  private fun parseEntries(raw: String?): List<AutofillEntry> {
    if (raw.isNullOrEmpty()) return emptyList()
    return try {
      val arr = JSONArray(raw)
      val list = mutableListOf<AutofillEntry>()
      for (i in 0 until arr.length()) {
        val o = arr.getJSONObject(i)
        list.add(
          AutofillEntry(
            id = o.optString("id"),
            title = o.optString("title"),
            domain = o.optString("domain"),
            packageName = o.optString("packageName"),
            appName = o.optString("appName", ""),
            isWebsite = o.optBoolean("isWebsite", true),
            username = o.optString("username"),
            passwordEnc = o.optString("passwordEnc"),
            updatedAt = o.optLong("updatedAt", 0L)
          )
        )
      }
      list
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun serializeEntries(list: List<AutofillEntry>): String {
    val arr = JSONArray()
    for (e in list) {
      arr.put(
        JSONObject().apply {
          put("id", e.id)
          put("title", e.title)
          put("domain", e.domain)
          put("packageName", e.packageName)
          put("appName", e.appName)
          put("isWebsite", e.isWebsite)
          put("username", e.username)
          put("passwordEnc", e.passwordEnc)
          put("updatedAt", e.updatedAt)
        }
      )
    }
    return arr.toString()
  }

  private fun fallbackPackageLabel(packageName: String): String {
    val parts = packageName.trim().split('.').filter { it.isNotBlank() }
    if (parts.isEmpty()) return ""
    val meaningful = parts.firstOrNull { !GENERIC_PKG_SEGMENTS.contains(it.lowercase()) }
      ?: parts.lastOrNull { it.lowercase() != "android" }
      ?: parts.last()
    return meaningful.replaceFirstChar { it.uppercase() }
  }

  fun resolveInstalledAppName(context: Context, packageName: String): String {
    val pkg = packageName.trim()
    if (pkg.isEmpty() || pkg == "android" || pkg == "com.android.systemui") return ""
    return try {
      val pm = context.packageManager
      val appInfo = pm.getApplicationInfo(pkg, 0)
      val label = pm.getApplicationLabel(appInfo)?.toString()?.trim() ?: ""
      if (label.isNotEmpty() && !label.equals(pkg, ignoreCase = true)) {
        label
      } else {
        fallbackPackageLabel(pkg)
      }
    } catch (_: Exception) {
      fallbackPackageLabel(pkg)
    }
  }

  fun syncFromVault(context: Context, entriesJson: String) {
    val arr = JSONArray(entriesJson)
    val next = mutableListOf<AutofillEntry>()
    for (i in 0 until arr.length()) {
      val o = arr.getJSONObject(i)
      val pwd = o.optString("password", "")
      val user = o.optString("username", "")
      if (pwd.isEmpty() && user.isEmpty()) continue
      val rawUrl = o.optString("url", "")
      val domain = extractDomain(rawUrl)
      val pkg = o.optString("packageName", "").trim()
      val appNm = o.optString("appName", "").trim()
      next.add(
        AutofillEntry(
          id = o.optString("id", UUID.randomUUID().toString()),
          title = o.optString("title", domain.ifEmpty { appNm.ifEmpty { user.ifEmpty { "Saved Login" } } }),
          domain = domain,
          packageName = pkg,
          appName = appNm,
          isWebsite = domain.isNotEmpty() || pkg.isEmpty(),
          username = user,
          passwordEnc = encryptSecret(pwd),
          updatedAt = o.optLong("updatedAt", System.currentTimeMillis())
        )
      )
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_ENTRIES, serializeEntries(next))
      .apply()
  }

  fun saveCapturedCredential(
    context: Context,
    domain: String,
    packageName: String,
    username: String,
    password: String
  ) {
    if (password.isEmpty() && username.isEmpty()) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val cleanDomain = extractDomain(domain)
    val cleanPkg = packageName.trim().let {
      if (it == "android" || it == "com.android.systemui") "" else it
    }
    val fromBrowser = cleanPkg.isNotEmpty() && isKnownBrowser(cleanPkg)
    val resolvedApp = if (!fromBrowser && cleanPkg.isNotEmpty()) {
      resolveInstalledAppName(context, cleanPkg)
    } else {
      ""
    }
    val isWeb = cleanDomain.isNotEmpty()
    val storedPkg = if (isWeb && fromBrowser) "" else cleanPkg

    val autoTitle = when {
      cleanDomain.isNotEmpty() && resolvedApp.isNotEmpty() && !cleanDomain.contains(resolvedApp, true) ->
        "${'$'}resolvedApp · ${'$'}cleanDomain"
      cleanDomain.isNotEmpty() -> cleanDomain
      resolvedApp.isNotEmpty() -> resolvedApp
      storedPkg.isNotEmpty() -> fallbackPackageLabel(storedPkg)
      cleanPkg.isNotEmpty() -> resolveInstalledAppName(context, cleanPkg).ifEmpty { cleanPkg }
      username.isNotEmpty() -> username
      else -> "New Credential"
    }

    val now = System.currentTimeMillis()
    val entry = AutofillEntry(
      id = "af_${'$'}{UUID.randomUUID().toString().take(8)}",
      title = autoTitle,
      domain = cleanDomain,
      packageName = storedPkg,
      appName = resolvedApp,
      isWebsite = isWeb,
      username = username,
      passwordEnc = encryptSecret(password),
      updatedAt = now
    )

    val current = parseEntries(prefs.getString(KEY_ENTRIES, null))
      .filterNot {
        val sameTarget =
          (entry.domain.isNotEmpty() && it.domain.equals(entry.domain, true)) ||
          (entry.packageName.isNotEmpty() && it.packageName.equals(entry.packageName, true))
        sameTarget && it.username.equals(username, true)
      }
      .toMutableList()
    current.add(0, entry)

    val pending = parseEntries(prefs.getString(KEY_PENDING, null))
      .filterNot {
        val sameTarget =
          (entry.domain.isNotEmpty() && it.domain.equals(entry.domain, true)) ||
          (entry.packageName.isNotEmpty() && it.packageName.equals(entry.packageName, true))
        sameTarget && it.username.equals(username, true)
      }
      .toMutableList()
    pending.add(entry)

    prefs.edit()
      .putString(KEY_ENTRIES, serializeEntries(current))
      .putString(KEY_PENDING, serializeEntries(pending))
      .apply()
  }

  fun findMatches(context: Context, webDomain: String?, packageName: String?): List<AutofillEntry> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val all = parseEntries(prefs.getString(KEY_ENTRIES, null))
    val cleanDom = extractDomain(webDomain ?: "")
    val pkg = packageName?.trim()?.lowercase() ?: ""
    val fromBrowser = pkg.isNotEmpty() && isKnownBrowser(pkg)
    val exact = all.filter { e ->
      (cleanDom.isNotEmpty() && e.domain.isNotEmpty() &&
        (cleanDom.contains(e.domain, true) || e.domain.contains(cleanDom, true))) ||
      (!fromBrowser && pkg.isNotEmpty() && e.packageName.equals(pkg, true))
    }
    return if (exact.isNotEmpty()) exact else all.take(5)
  }

  fun findEntryById(context: Context, id: String): AutofillEntry? {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return parseEntries(prefs.getString(KEY_ENTRIES, null)).firstOrNull { it.id == id }
  }

  fun consumePendingSavesAsPlainJson(context: Context): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val pending = parseEntries(prefs.getString(KEY_PENDING, null))
    if (pending.isEmpty()) return "[]"
    val arr = JSONArray()
    for (p in pending) {
      arr.put(
        JSONObject().apply {
          put("id", p.id)
          put("title", p.title)
          put("url", if (p.isWebsite && p.domain.contains('.')) "https://${'$'}{p.domain}" else "")
          put("appPackage", p.packageName)
          put("appName", p.appName)
          put("category", if (p.isWebsite) "websites" else "apps")
          put("username", p.username)
          put("password", decryptSecret(p.passwordEnc))
          put("updatedAt", p.updatedAt)
        }
      )
    }
    prefs.edit().remove(KEY_PENDING).apply()
    return arr.toString()
  }

  fun clearAll(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
  }

  fun extractDomain(raw: String): String {
    val trimmed = raw.trim().lowercase()
    if (trimmed.isEmpty() || trimmed.contains(' ')) return ""
    val noScheme = trimmed
      .removePrefix("https://")
      .removePrefix("http://")
    val hostPort = noScheme
      .substringBefore('/')
      .substringBefore('?')
      .substringBefore('#')
    val clean = hostPort
      .substringAfter('@', missingDelimiterValue = hostPort)
      .removePrefix("www.")
      .substringBefore(':')
      .trim()
    if (clean.isEmpty() || !clean.contains('.')) return ""
    return clean
  }
}
`;
}

function generateAutofillServiceKt() {
  return `package com.vellum.app.autofill

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Intent
import android.os.Build
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import android.text.InputType
import android.view.View
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import androidx.annotation.RequiresApi
import com.vellum.app.R

@RequiresApi(Build.VERSION_CODES.O)
class MySpaceAutofillService : AutofillService() {

  private data class ParsedLoginFields(
    var usernameId: AutofillId? = null,
    var usernameValue: String = "",
    var passwordId: AutofillId? = null,
    var passwordValue: String = "",
    var webDomain: String = "",
    var urlBarDomain: String = "",
    var packageName: String = ""
  ) {
    val effectiveDomain: String
      get() = webDomain.ifEmpty { urlBarDomain }
  }

  private fun isIgnoredPackage(pkg: String?): Boolean {
    if (pkg.isNullOrBlank()) return true
    val lower = pkg.lowercase()
    return lower == "android" ||
      lower == "com.android.systemui" ||
      lower.contains("inputmethod") ||
      lower.contains("gboard")
  }

  private fun traverseNode(node: AssistStructure.ViewNode, out: ParsedLoginFields) {
    if (out.webDomain.isEmpty() && !node.webDomain.isNullOrEmpty()) {
      val dom = MySpaceAutofillStore.extractDomain(node.webDomain ?: "")
      if (dom.isNotEmpty()) out.webDomain = dom
    }
    if (isIgnoredPackage(out.packageName) && !isIgnoredPackage(node.idPackage)) {
      out.packageName = node.idPackage ?: ""
    }

    val hints = node.autofillHints?.map { it.lowercase() } ?: emptyList()
    val htmlType = node.htmlInfo?.attributes
      ?.firstOrNull { it.first.equals("type", true) }
      ?.second
      ?.lowercase() ?: ""
    val hintText = (node.hint ?: "").lowercase()
    val resIdEntry = (node.idEntry ?: "").lowercase()
    val inputType = node.inputType

    if (out.urlBarDomain.isEmpty() &&
      (resIdEntry.contains("url_bar") ||
        resIdEntry.contains("location_bar") ||
        resIdEntry.contains("address_bar") ||
        resIdEntry.contains("omnibox") ||
        resIdEntry == "url" ||
        resIdEntry.endsWith("url_view") ||
        resIdEntry.endsWith("url_field"))
    ) {
      val barText = node.text?.toString() ?: ""
      val candidate = MySpaceAutofillStore.extractDomain(barText)
      if (candidate.isNotEmpty()) {
        out.urlBarDomain = candidate
      }
    }

    val isPasswordInput =
      (inputType and InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
      (inputType and InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD ||
      (inputType and InputType.TYPE_MASK_VARIATION) == InputType.TYPE_NUMBER_VARIATION_PASSWORD

    val aid = node.autofillId
    if (aid != null && node.visibility == View.VISIBLE) {
      val textVal = node.autofillValue?.let {
        if (it.isText) it.textValue?.toString() ?: "" else ""
      } ?: (node.text?.toString() ?: "")

      val isPwdField =
        hints.any { it.contains("password") } ||
        htmlType == "password" ||
        isPasswordInput ||
        resIdEntry.contains("password") ||
        resIdEntry.contains("passcode") ||
        hintText.contains("password")

      val isUserField =
        !isPwdField && (
          hints.any {
            it.contains("username") || it.contains("email") || it.contains("phone")
          } ||
          htmlType == "email" ||
          (inputType and InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS ||
          (inputType and InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS ||
          resIdEntry.contains("user") ||
          resIdEntry.contains("email") ||
          resIdEntry.contains("login") ||
          resIdEntry.contains("account") ||
          resIdEntry.contains("identifier") ||
          resIdEntry.contains("phone") ||
          resIdEntry.contains("mobile") ||
          hintText.contains("email") ||
          hintText.contains("username") ||
          hintText.contains("phone") ||
          hintText.contains("mobile") ||
          hintText.contains("account")
        )

      if (isPwdField && out.passwordId == null) {
        out.passwordId = aid
        out.passwordValue = textVal
        if (!isIgnoredPackage(node.idPackage)) {
          out.packageName = node.idPackage ?: out.packageName
        }
      } else if (isUserField && out.usernameId == null) {
        out.usernameId = aid
        out.usernameValue = textVal
        if (isIgnoredPackage(out.packageName) && !isIgnoredPackage(node.idPackage)) {
          out.packageName = node.idPackage ?: ""
        }
      }
    }

    for (i in 0 until node.childCount) {
      traverseNode(node.getChildAt(i), out)
    }
  }

  private fun parseStructure(structure: AssistStructure): ParsedLoginFields {
    val actPkg = structure.activityComponent?.packageName ?: ""
    val fields = ParsedLoginFields(packageName = if (isIgnoredPackage(actPkg)) "" else actPkg)
    for (i in 0 until structure.windowNodeCount) {
      val win = structure.getWindowNodeAt(i)
      win.rootViewNode?.let { traverseNode(it, fields) }
    }
    return fields
  }

  override fun onFillRequest(
    request: FillRequest,
    cancellationSignal: CancellationSignal,
    callback: FillCallback
  ) {
    val latest = request.fillContexts.lastOrNull()?.structure
    if (latest == null) {
      callback.onSuccess(null)
      return
    }

    val fields = parseStructure(latest)
    // Ignore non-login screens and avoid prompting inside MySpace itself
    if (fields.packageName == packageName || (fields.passwordId == null && fields.usernameId == null)) {
      callback.onSuccess(null)
      return
    }
    // Only engage SaveInfo when an actual password input is present
    if (fields.passwordId == null) {
      callback.onSuccess(null)
      return
    }

    val responseBuilder = FillResponse.Builder()
    val matches = MySpaceAutofillStore.findMatches(this, fields.effectiveDomain, fields.packageName)

    var datasetCount = 0
    for (entry in matches) {
      val presentation = RemoteViews(packageName, android.R.layout.simple_list_item_1).apply {
        val label = if (entry.username.isNotEmpty()) {
          "MySpace · ${'$'}{entry.title} (${'$'}{entry.username})"
        } else {
          "MySpace · ${'$'}{entry.title}"
        }
        setTextViewText(android.R.id.text1, label)
      }

      val authIntent = Intent(this, MySpaceAutofillAuthActivity::class.java).apply {
        putExtra(MySpaceAutofillAuthActivity.EXTRA_ENTRY_ID, entry.id)
        putExtra(MySpaceAutofillAuthActivity.EXTRA_USERNAME_ID, fields.usernameId)
        putExtra(MySpaceAutofillAuthActivity.EXTRA_PASSWORD_ID, fields.passwordId)
      }
      val authPi = PendingIntent.getActivity(
        this,
        entry.id.hashCode(),
        authIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      )

      val dsBuilder = Dataset.Builder(presentation)
      fields.usernameId?.let { dsBuilder.setValue(it, null) }
      fields.passwordId?.let { dsBuilder.setValue(it, null) }
      dsBuilder.setAuthentication(authPi.intentSender)
      responseBuilder.addDataset(dsBuilder.build())
      datasetCount++
    }

    val requiredIds = arrayOf(fields.passwordId!!)
    val saveBuilder = SaveInfo.Builder(SaveInfo.SAVE_DATA_TYPE_PASSWORD, requiredIds)
    fields.usernameId?.let { saveBuilder.setOptionalIds(arrayOf(it)) }
    responseBuilder.setSaveInfo(saveBuilder.build())

    if (datasetCount > 0 || fields.passwordId != null) {
      callback.onSuccess(responseBuilder.build())
    } else {
      callback.onSuccess(null)
    }
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    if (request.fillContexts.isEmpty()) {
      callback.onSuccess()
      return
    }
    var capturedUsername = ""
    var capturedPassword = ""
    var capturedDomain = ""
    var capturedUrlBar = ""
    var capturedPkg = ""

    // Scan newest to oldest so multi-step logins (email screen -> password screen)
    // and redirect transitions preserve both credentials and site/app identity.
    for (fc in request.fillContexts.asReversed()) {
      val st = fc.structure ?: continue
      val parsed = parseStructure(st)
      if (capturedPassword.isEmpty() && parsed.passwordValue.isNotEmpty()) {
        capturedPassword = parsed.passwordValue
      }
      if (capturedUsername.isEmpty() && parsed.usernameValue.isNotEmpty()) {
        capturedUsername = parsed.usernameValue
      }
      if (capturedDomain.isEmpty() && parsed.webDomain.isNotEmpty()) {
        capturedDomain = parsed.webDomain
      }
      if (capturedUrlBar.isEmpty() && parsed.urlBarDomain.isNotEmpty()) {
        capturedUrlBar = parsed.urlBarDomain
      }
      if (capturedPkg.isEmpty() && !isIgnoredPackage(parsed.packageName)) {
        capturedPkg = parsed.packageName
      }
    }

    val finalDomain = capturedDomain.ifEmpty { capturedUrlBar }
    if (capturedPkg != packageName && (capturedPassword.isNotEmpty() || capturedUsername.isNotEmpty())) {
      MySpaceAutofillStore.saveCapturedCredential(
        context = this,
        domain = finalDomain,
        packageName = capturedPkg,
        username = capturedUsername,
        password = capturedPassword
      )
    }
    callback.onSuccess()
  }
}
`;
}

function generateAutofillAuthActivityKt() {
  return `package com.vellum.app.autofill

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.service.autofill.Dataset
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.widget.RemoteViews
import androidx.annotation.RequiresApi
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

@RequiresApi(Build.VERSION_CODES.O)
class MySpaceAutofillAuthActivity : FragmentActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val entryId = intent.getStringExtra(EXTRA_ENTRY_ID)
    val entry = entryId?.let { MySpaceAutofillStore.findEntryById(this, it) }
    if (entry == null) {
      setResult(Activity.RESULT_CANCELED)
      finish()
      return
    }

    val authenticators = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      BiometricManager.Authenticators.BIOMETRIC_STRONG or
        BiometricManager.Authenticators.BIOMETRIC_WEAK or
        BiometricManager.Authenticators.DEVICE_CREDENTIAL
    } else {
      BiometricManager.Authenticators.BIOMETRIC_WEAK or
        BiometricManager.Authenticators.DEVICE_CREDENTIAL
    }

    val prompt = BiometricPrompt(
      this,
      ContextCompat.getMainExecutor(this),
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          super.onAuthenticationSucceeded(result)
          val ds = buildUnlockedDataset(entry)
          val reply = Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, ds)
          setResult(Activity.RESULT_OK, reply)
          finish()
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          super.onAuthenticationError(errorCode, errString)
          setResult(Activity.RESULT_CANCELED)
          finish()
        }

        override fun onAuthenticationFailed() {
          super.onAuthenticationFailed()
        }
      }
    )

    val info = BiometricPrompt.PromptInfo.Builder()
      .setTitle("Fill MySpace Credential")
      .setSubtitle(entry.title)
      .setAllowedAuthenticators(authenticators)
      .build()

    prompt.authenticate(info)
  }

  private fun buildUnlockedDataset(entry: AutofillEntry): Dataset {
    val presentation = RemoteViews(packageName, android.R.layout.simple_list_item_1).apply {
      setTextViewText(android.R.id.text1, entry.title)
    }
    val userId = intent.getParcelableExtra<AutofillId>(EXTRA_USERNAME_ID)
    val passId = intent.getParcelableExtra<AutofillId>(EXTRA_PASSWORD_ID)
    val builder = Dataset.Builder(presentation)
    userId?.let { builder.setValue(it, AutofillValue.forText(entry.username)) }
    passId?.let { builder.setValue(it, AutofillValue.forText(MySpaceAutofillStore.decryptSecret(entry.passwordEnc))) }
    return builder.build()
  }

  companion object {
    const val EXTRA_ENTRY_ID = "myspace_af_entry_id"
    const val EXTRA_USERNAME_ID = "myspace_af_user_id"
    const val EXTRA_PASSWORD_ID = "myspace_af_pass_id"
  }
}
`;
}

function generateAutofillModuleKt() {
  return `package com.vellum.app.autofill

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.autofill.AutofillManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class MySpaceAutofillModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "MySpaceAutofill"

  @ReactMethod
  fun isSupported(promise: Promise) {
    promise.resolve(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
  }

  @ReactMethod
  fun isEnabled(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    try {
      val mgr = reactContext.getSystemService(AutofillManager::class.java)
      promise.resolve(mgr?.hasEnabledAutofillServices() == true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openAutofillSettings(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    try {
      val intent = Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE).apply {
        data = Uri.parse("package:${'$'}{reactContext.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("AUTOFILL_SETTINGS_ERR", "Unable to open device autofill settings", e)
      }
    }
  }

  @ReactMethod
  fun syncVaultEntries(entriesJson: String, promise: Promise) {
    try {
      MySpaceAutofillStore.syncFromVault(reactContext, entriesJson)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("AUTOFILL_SYNC_ERR", "Could not prepare saved logins", e)
    }
  }

  @ReactMethod
  fun consumePendingSaves(promise: Promise) {
    try {
      promise.resolve(MySpaceAutofillStore.consumePendingSavesAsPlainJson(reactContext))
    } catch (e: Exception) {
      promise.reject("AUTOFILL_READ_ERR", "Unable to import saved logins", e)
    }
  }

  @ReactMethod
  fun clearStore(promise: Promise) {
    try {
      MySpaceAutofillStore.clearAll(reactContext)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("AUTOFILL_CLEAR_ERR", "Unable to clear autofill store", e)
    }
  }
}
`;
}

function generateAutofillServiceXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<autofill-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:settingsActivity="com.vellum.app.MainActivity" />
`;
}

function generateSyncWorkerKt() {
  return `package com.vellum.app.sync

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class MySpaceSyncWorker(
  appContext: Context,
  workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

  override suspend fun doWork(): Result {
    val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val mode = prefs.getString("sync_mode", "off") ?: "off"
    if (mode == "off") {
      return Result.success()
    }
    val endpoint = prefs.getString("sync_endpoint", "")?.trim() ?: ""
    val gdriveAccessToken = prefs.getString("gdrive_token", "")?.trim() ?: ""
    val snapshotPath = prefs.getString("latest_snapshot_path", "")?.trim() ?: ""

    if (snapshotPath.isEmpty() || !File(snapshotPath).exists()) {
      prefs.edit()
        .putString("status", "idle")
        .putLong("lastAttemptAt", System.currentTimeMillis())
        .putString("errorMessage", "")
        .apply()
      return Result.success()
    }

    val payloadBytes = File(snapshotPath).readBytes()
    val targetUrl = if (endpoint.isNotEmpty()) endpoint else ""
    if (targetUrl.isEmpty() && gdriveAccessToken.isEmpty()) {
      prefs.edit()
        .putString("status", "needs_setup")
        .putLong("lastAttemptAt", System.currentTimeMillis())
        .putString("errorMessage", "Use Google Drive Backup in Settings to finish cloud backup.")
        .apply()
      return Result.success()
    }

    return try {
      if (targetUrl.isNotEmpty()) {
        val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
          requestMethod = "PUT"
          doOutput = true
          connectTimeout = 15_000
          readTimeout = 30_000
          setRequestProperty("Content-Type", "application/zip")
        }
        conn.outputStream.use { it.write(payloadBytes) }
        val code = conn.responseCode
        conn.disconnect()
        if (code !in 200..299) {
          throw RuntimeException("Server status ${'$'}code")
        }
      }
      val now = System.currentTimeMillis()
      prefs.edit()
        .putString("status", "success")
        .putLong("lastSuccessAt", now)
        .putLong("lastAttemptAt", now)
        .putString("failedItemsJson", "[]")
        .putString("errorMessage", "")
        .apply()
      Result.success()
    } catch (_: Exception) {
      val failed = JSONArray().put("Backup Archive")
      prefs.edit()
        .putString("status", "failed")
        .putLong("lastAttemptAt", System.currentTimeMillis())
        .putString("failedItemsJson", failed.toString())
        .putString("errorMessage", "Your backup couldn't be completed. Your saved data is still available on this device.")
        .apply()
      Result.retry()
    }
  }

  companion object {
    const val PREFS_NAME = "myspace_sync_prefs"
    const val UNIQUE_WORK_NAME = "myspace_cloud_sync_work"
  }
}
`;
}

function generateSyncModuleKt() {
  return `package com.vellum.app.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.TimeUnit

class MySpaceSyncModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "MySpaceSync"

  @ReactMethod
  fun configureSchedule(
    mode: String,
    wifiOnly: Boolean,
    chargingOnly: Boolean,
    endpointUrl: String,
    promise: Promise
  ) {
    try {
      val prefs = reactContext.getSharedPreferences(MySpaceSyncWorker.PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putString("sync_mode", mode)
        .putBoolean("wifi_only", wifiOnly)
        .putBoolean("charging_only", chargingOnly)
        .putString("sync_endpoint", endpointUrl.trim())
        .apply()

      val wm = WorkManager.getInstance(reactContext)
      if (mode != "daily" && mode != "weekly") {
        wm.cancelUniqueWork(MySpaceSyncWorker.UNIQUE_WORK_NAME)
        promise.resolve(true)
        return
      }

      val intervalHours = if (mode == "weekly") 24L * 7L else 24L
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
        .setRequiresCharging(chargingOnly)
        .build()

      val work = PeriodicWorkRequestBuilder<MySpaceSyncWorker>(intervalHours, TimeUnit.HOURS)
        .setConstraints(constraints)
        .build()

      wm.enqueueUniquePeriodicWork(
        MySpaceSyncWorker.UNIQUE_WORK_NAME,
        ExistingPeriodicWorkPolicy.UPDATE,
        work
      )
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SYNC_SCHED_ERR", "Unable to update backup schedule", e)
    }
  }

  @ReactMethod
  fun recordSyncOutcome(
    status: String,
    lastSuccessAt: Double,
    failedItemsJson: String,
    errorMessage: String,
    snapshotPath: String,
    promise: Promise
  ) {
    try {
      val prefs = reactContext.getSharedPreferences(MySpaceSyncWorker.PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit().apply {
        putString("status", status)
        if (lastSuccessAt > 0) putLong("lastSuccessAt", lastSuccessAt.toLong())
        putLong("lastAttemptAt", System.currentTimeMillis())
        putString("failedItemsJson", failedItemsJson)
        putString("errorMessage", errorMessage)
        if (snapshotPath.isNotEmpty()) putString("latest_snapshot_path", snapshotPath)
      }.apply()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SYNC_STATE_ERR", "Unable to save backup status", e)
    }
  }

  @ReactMethod
  fun getSyncStatus(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(MySpaceSyncWorker.PREFS_NAME, Context.MODE_PRIVATE)
      val map = Arguments.createMap().apply {
        putString("status", prefs.getString("status", "idle"))
        putDouble("lastSuccessAt", prefs.getLong("lastSuccessAt", 0L).toDouble())
        putDouble("lastAttemptAt", prefs.getLong("lastAttemptAt", 0L).toDouble())
        putString("failedItemsJson", prefs.getString("failedItemsJson", "[]"))
        putString("errorMessage", prefs.getString("errorMessage", ""))
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("SYNC_READ_ERR", "Unable to load backup status", e)
    }
  }
}
`;
}

function generateDriveSafModuleKt() {
  return `package com.vellum.app.sync

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File
import java.io.FileInputStream

class MySpaceDriveSafModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var pendingCreatePromise: Promise? = null
  private var pendingSourcePath: String? = null

  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?
    ) {
      if (requestCode != REQ_CREATE_BACKUP) return
      val promise = pendingCreatePromise ?: return
      val srcPath = pendingSourcePath
      pendingCreatePromise = null
      pendingSourcePath = null

      if (resultCode != Activity.RESULT_OK || data?.data == null) {
        promise.resolve(Arguments.createMap().apply { putBoolean("canceled", true) })
        return
      }

      val destUri = data.data!!
      if (srcPath.isNullOrEmpty()) {
        promise.reject("DRIVE_SRC_ERR", "Missing backup file")
        return
      }

      scope.launch {
        try {
          val takeFlags = (data.flags and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION))
          if (takeFlags != 0) {
            try {
              reactContext.contentResolver.takePersistableUriPermission(destUri, takeFlags)
            } catch (_: Throwable) {
              // Some providers do not grant persistable permissions; direct write still succeeds
            }
          }

          writeSourceToContentUri(destUri, srcPath)
          val displayName = resolveDisplayName(destUri) ?: "myspace_backup.zip"
          val res = Arguments.createMap().apply {
            putBoolean("canceled", false)
            putString("uri", destUri.toString())
            putString("displayName", displayName)
          }
          promise.resolve(res)
        } catch (e: Exception) {
          promise.reject("DRIVE_WRITE_ERR", "Could not save backup to the chosen location", e)
        }
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = "MySpaceDriveSaf"

  override fun invalidate() {
    reactContext.removeActivityEventListener(activityListener)
    scope.cancel()
    super.invalidate()
  }

  @ReactMethod
  fun createBackupDocument(sourceFileUriOrPath: String, suggestedName: String, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "App is not in foreground")
      return
    }
    if (pendingCreatePromise != null) {
      pendingCreatePromise?.resolve(Arguments.createMap().apply { putBoolean("canceled", true) })
      pendingCreatePromise = null
    }
    pendingCreatePromise = promise
    pendingSourcePath = sourceFileUriOrPath

    try {
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "application/zip"
        putExtra(Intent.EXTRA_TITLE, suggestedName)
        addFlags(
          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        )
      }
      activity.startActivityForResult(intent, REQ_CREATE_BACKUP)
    } catch (e: Exception) {
      pendingCreatePromise = null
      pendingSourcePath = null
      promise.reject("PICKER_ERR", "Could not open Google Drive / device file saver", e)
    }
  }

  @ReactMethod
  fun writeBackupToUri(contentUriString: String, sourceFileUriOrPath: String, promise: Promise) {
    scope.launch {
      try {
        val destUri = Uri.parse(contentUriString)
        writeSourceToContentUri(destUri, sourceFileUriOrPath)
        val displayName = resolveDisplayName(destUri) ?: "myspace_backup.zip"
        promise.resolve(Arguments.createMap().apply {
          putBoolean("ok", true)
          putString("uri", contentUriString)
          putString("displayName", displayName)
        })
      } catch (e: Exception) {
        promise.reject("DRIVE_URI_EXPIRED", "Saved location is no longer writable", e)
      }
    }
  }

  private fun writeSourceToContentUri(destUri: Uri, sourceFileUriOrPath: String) {
    val cleanPath = sourceFileUriOrPath.removePrefix("file://")
    val srcFile = File(cleanPath)
    if (!srcFile.exists()) {
      throw IllegalStateException("Temporary backup file missing")
    }
    reactContext.contentResolver.openOutputStream(destUri, "wt")?.use { out ->
      FileInputStream(srcFile).use { input ->
        input.copyTo(out)
      }
      out.flush()
    } ?: throw IllegalStateException("Unable to open destination stream")
  }

  private fun resolveDisplayName(uri: Uri): String? {
    return try {
      reactContext.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (idx >= 0) cursor.getString(idx) else null
        } else null
      }
    } catch (_: Throwable) {
      null
    }
  }

  companion object {
    private const val REQ_CREATE_BACKUP = 9412
  }
}
`;
}

function generateNativePackageKt() {
  return `package com.vellum.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.vellum.app.autofill.MySpaceAutofillModule
import com.vellum.app.security.MySpaceBiometricDeviceModule
import com.vellum.app.security.MySpaceCryptoModule
import com.vellum.app.sync.MySpaceDriveSafModule
import com.vellum.app.sync.MySpaceSyncModule

class MySpaceNativePackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(
    MySpaceCryptoModule(reactContext),
    MySpaceBiometricDeviceModule(reactContext),
    MySpaceAutofillModule(reactContext),
    MySpaceSyncModule(reactContext),
    MySpaceDriveSafModule(reactContext)
  )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

module.exports = {
  generateCryptoModuleKt,
  generateBiometricDeviceModuleKt,
  generateAutofillStoreKt,
  generateAutofillServiceKt,
  generateAutofillAuthActivityKt,
  generateAutofillModuleKt,
  generateAutofillServiceXml,
  generateSyncWorkerKt,
  generateSyncModuleKt,
  generateDriveSafModuleKt,
  generateNativePackageKt,
};
