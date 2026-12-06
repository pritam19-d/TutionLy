# Tution.ly --- Android Installation Guide

Tution.ly is distributed as an APK and is not currently installed
through the Google Play Store. Follow this guide to install it safely on
an Android device.

> **Before you begin:** Download the APK only from the official
> Tution.ly GitHub repository. Android settings differ slightly between
> manufacturers (Samsung, Xiaomi, OnePlus, Motorola, Pixel, etc.), so
> the names of some menus may vary.

## 1. Download the APK

1.  Open the official [Tution.ly GitHub
    repository](https://github.com/pritam19-d/TutionLy).
2.  Download **`TutionLy.apk`** from the repository.
3.  Wait for the download to finish.
4.  Open your phone's **Files / My Files / File Manager** app and locate
    the APK in **Downloads**.

**Direct APK download:** [Download
TutionLy.apk](https://github.com/pritam19-d/TutionLy/raw/refs/heads/master/TutionLy.apk)

Only install an APK if it came from the official repository and you
trust its source.

## 2. Allow installation from this source

Android blocks APK installation from browsers and file managers by
default. You must allow the app you used to open the APK to install
unknown apps.

1.  Tap the downloaded `TutionLy.apk` file.
2.  If Android displays **"For your security, your phone is not allowed
    to install unknown apps from this source"**, tap **Settings**.
3.  Enable **Allow from this source** for the app shown (for example,
    Chrome or Files).
4.  Return to the APK installation screen.
5.  Tap **Install** and wait for the installation to complete.
6.  Tap **Open**.

You can also find this setting manually:

-   **Android 8 and later:** Settings → Apps → Special app access →
    Install unknown apps.
-   Select the browser or file manager you used, then enable **Allow
    from this source**.

**Security recommendation:** Once Tution.ly is installed, return to this
setting and switch **Allow from this source** off again. You can enable
it temporarily the next time you install an APK from a source you trust.

## 3. If Google Play Protect blocks the installation

Google Play Protect checks apps installed from outside the Play Store.
It may show a warning because an app is not distributed through Google
Play, or it may block an app it considers potentially harmful.

**First, read the warning carefully.** Do not bypass a warning that
identifies malware, suspicious behaviour, or a harmful app. If you are
unsure why the APK was blocked, stop and verify that you downloaded the
correct file from the official repository.

If you have independently verified the APK and Android is only
preventing installation because it is an unrecognised app, you may
review the Play Protect settings:

1.  Open the **Google Play Store** app.
2.  Tap your **profile picture** in the top-right corner.
3.  Select **Play Protect**.
4.  Tap the **Settings** gear icon.
5.  Find **Scan apps with Play Protect**.
6.  If you choose to switch it off for troubleshooting, do so only
    temporarily and only if you understand the security risk.
7.  Return to the APK installer and try again, if Android still offers
    an installation option.
8.  **Immediately return to Play Protect settings and turn "Scan apps
    with Play Protect" back on.**

Menu labels and available options can vary by Android version and
device. Some devices do not allow a user to proceed past a Play Protect
block. Do not try to defeat a malware or harmful-app warning.

> **Important:** Disabling Play Protect reduces protection for the
> device; it is not a normal requirement for installing every APK. Keep
> it enabled whenever possible. Tution.ly does not require users to
> leave Play Protect disabled.

## 4. If Android shows "Restricted setting"

Some Android versions restrict sensitive app access for apps installed
outside an app store. This is separate from the **Install unknown apps**
setting.

Only if Android displays a **"Restricted setting"** warning when you try
to enable a specific feature:

1.  Open **Settings → Apps → Tution.ly** (or **App info**).
2.  Tap the three-dot menu in the top-right corner, if it is available.
3.  Select **Allow restricted settings**.
4.  Confirm the warning only if you trust the APK and understand which
    access you are enabling.
5.  Return to the relevant feature and grant only the access it needs.

This option is not present on every Android device or for every
permission. **Do not enable restricted settings pre-emptively.** If the
option is missing, do not try to work around the restriction.

## 5. Grant Tution.ly permissions

Tution.ly works offline for its core student and fee-management
features. Some optional features need Android permissions. You can grant
or review them from the app or from Android Settings.

To review permissions manually:

1.  Open **Settings → Apps → Tution.ly → Permissions**.
2.  Select a permission.
3.  Choose the appropriate option, such as **Allow** or **Don't allow**.
4.  Return to Tution.ly and retry the feature.

### Permission details

  ------------------------------------------------------------------------
  Permission / access      Why Tution.ly may       What happens if you
                           request it              deny it
  ------------------------ ----------------------- -----------------------
  **SMS** (`SEND_SMS`)     Sending SMS messages,   Core offline features
                           such as student/parent  remain available, but
                           welcome messages or     SMS sending will not
                           other SMS features.     work.

  **Phone**                Detecting available SIM SIM detection or
  (`READ_PHONE_STATE`)     information for         selection may not work.
                           SMS-related             
                           functionality and SIM   
                           selection.              

  **Notifications**        Showing notifications   Notifications may not
  (`POST_NOTIFICATIONS`)   on Android 13 and       appear.
                           later.                  

  **Biometric / device     Using the device's      Biometric
  authentication**         supported               authentication may be
                           authentication method   unavailable; use
                           for app-lock            another supported
                           functionality.          device-authentication
                                                   method if offered.

  **Contacts picker**      Selecting a contact     You can enter the
                           when you choose to use  details manually
                           the contact picker.     instead. Tution.ly does
                                                   not need general access
                                                   to your entire contacts
                                                   list for this picker
                                                   flow.

  **Background / boot      Allowing scheduled app  Some scheduled
  scheduling**             tasks or reminders to   behaviour may not
                           be restored after a     resume as expected
                           device restart, where   after a restart.
                           supported by Android.   
  ------------------------------------------------------------------------

Android may display different permission names or group permissions
together depending on the device and OS version.

### A note about SMS permissions

Tution.ly does not need SMS permission just to manage students, records,
or monthly fees offline. Grant SMS and Phone access only if you want to
use the SMS-related features.

When Android shows a permission prompt inside Tution.ly:

1.  Read the permission name and explanation.
2.  Tap **Allow** if you want to use the related feature.
3.  Tap **Don't allow** if you do not want that feature to access the
    permission.
4.  You can review or change the decision later from **Settings → Apps →
    Tution.ly → Permissions**.

## 6. Confirm installation and finish setup

After installation:

1.  Open **Tution.ly** from your app drawer.
2.  Complete the initial setup shown in the app.
3.  Grant optional permissions only when you use the feature that needs
    them.
4.  If you temporarily changed Play Protect settings, confirm that
    **Scan apps with Play Protect** is enabled again.
5.  If you enabled **Allow from this source**, turn it off again for the
    browser or file manager.

## Troubleshooting

### "App not installed"

-   Confirm that the APK download completed successfully.
-   Make sure your device meets the app's Android version requirement
    (Android 10 or later).
-   Check that you have enough free storage.
-   If an older build is already installed, an APK signed differently
    may not install as an update. Do not uninstall an existing app if it
    contains data you need to keep; first make sure you have a backup.
-   Download the APK again from the official repository if the file may
    be incomplete.

### I cannot find "Install unknown apps"

Open **Settings** and use its search bar to search for **Install unknown
apps**. On some devices it is under **Special app access**.

### SMS is not working

-   Check **Settings → Apps → Tution.ly → Permissions**.
-   Allow SMS if you want to use SMS features.
-   Allow Phone access if the app needs to detect or select a SIM.
-   On Android 13 or later, allow notifications if you want the app to
    show notifications.
-   Check that your SIM has SMS service and that your mobile operator
    permits outgoing SMS.

### I denied a permission by mistake

Open **Settings → Apps → Tution.ly → Permissions**, select the relevant
permission, and change it if Android allows it. You can also trigger the
feature again in the app to see whether Android displays its permission
prompt.

------------------------------------------------------------------------

## Security reminder

-   Install Tution.ly only from the official repository.
-   Do not install APKs forwarded by unknown people or downloaded from
    unofficial websites.
-   Do not leave Play Protect disabled.
-   Turn off **Allow from this source** after installation.
-   Grant only the permissions you need.
-   Never bypass a warning that specifically identifies an app as
    harmful or malicious.

**Tution.ly is designed for offline use.** Its core student and
monthly-fee management features do not require a cloud account or an
internet connection.
