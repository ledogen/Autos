// desktop/host.cc: the Windows wrapper (DEC-819). One Win32 window holding one WebView2 (Microsoft's Chromium, already on
// the PC) that serves game/ (= dist/) at https://roamer.example. Built from any OS by desktop/build.mjs. No C++ library.
//
// Three choices here are load-bearing; the evidence is in desktop/NOTES.md:
//  - WINDOWED hosting (CreateCoreWebView2Controller), never the composition controller: visual hosting breaks the Gamepad and
//    Pointer Lock APIs (WebView2Feedback 4968) and cannot start at all under Proton (Proton 10505).
//  - AllowHostInputProcessing stays off (its default): on, it kills Xbox pads (WebView2Feedback 5406). The price is no Steam overlay.
//  - ORIGIN never changes: every save is stored under it, so a new name loses every player's run.
#include <windows.h>
#include <shlobj.h>
#include <shellapi.h>
#include "WebView2.h"

#define HOST L"roamer.example"
#define ORIGIN L"https://roamer.example/"
#define TITLE L"The Roamer"
enum { QUIT_TIMER = 1 };

static HWND g_wnd;
static ICoreWebView2Environment *g_env;
static ICoreWebView2Controller *g_ctl;
static ICoreWebView2 *g_web;
static bool g_full, g_quitting;
static WINDOWPLACEMENT g_place = { sizeof g_place };
static WCHAR g_dir[MAX_PATH], g_data[MAX_PATH + 32], g_ini[MAX_PATH + 64];

// A COM callback made from a plain function: F's arguments are I::Invoke's. Never freed early: a dozen live for the whole run.
template <class I, class M> struct Cb;
template <class I, class... A> struct Cb<I, HRESULT (STDMETHODCALLTYPE I::*)(A...)> final : I {
  typedef HRESULT (*Fn)(A...);
  LONG refs = 1; const IID &iid; Fn fn;
  Cb (const IID &i, Fn f) : iid(i), fn(f) {}
  HRESULT STDMETHODCALLTYPE QueryInterface (REFIID r, void **o) override {
    if (!IsEqualIID(r, IID_IUnknown) && !IsEqualIID(r, iid)) { *o = nullptr; return E_NOINTERFACE; }
    *o = this; AddRef(); return S_OK;
  }
  ULONG STDMETHODCALLTYPE AddRef () override { return InterlockedIncrement(&refs); }
  ULONG STDMETHODCALLTYPE Release () override { return InterlockedDecrement(&refs); }
  HRESULT STDMETHODCALLTYPE Invoke (A... a) override { return fn(a...); }
};
#define CB(I, ...) (new Cb<I, decltype(&I::Invoke)>(IID_##I, __VA_ARGS__))
#define QI(from, I, out) SUCCEEDED((from)->QueryInterface(IID_##I, (void **)&(out)))

static bool debugging () { return wcsstr(GetCommandLineW(), L"--debug"); }   // DevTools, and the port desktop/check.mjs drives

// How the engine is started. The SDK's ready-made class for this needs the MSVC library, so: by hand, only what is used.
struct Options final : ICoreWebView2EnvironmentOptions, ICoreWebView2EnvironmentOptions3 {
  static HRESULT text (LPCWSTR v, LPWSTR *o) {
    size_t n = (lstrlenW(v) + 1) * sizeof(WCHAR);
    *o = (LPWSTR)CoTaskMemAlloc(n); if (!*o) return E_OUTOFMEMORY;
    memcpy(*o, v, n); return S_OK;
  }
  HRESULT STDMETHODCALLTYPE QueryInterface (REFIID r, void **o) override {
    if (IsEqualIID(r, IID_IUnknown) || IsEqualIID(r, IID_ICoreWebView2EnvironmentOptions)) *o = (ICoreWebView2EnvironmentOptions *)this;
    else if (IsEqualIID(r, IID_ICoreWebView2EnvironmentOptions3)) *o = (ICoreWebView2EnvironmentOptions3 *)this;
    else { *o = nullptr; return E_NOINTERFACE; }
    return S_OK;
  }
  ULONG STDMETHODCALLTYPE AddRef () override { return 2; }   // a static: never freed
  ULONG STDMETHODCALLTYPE Release () override { return 1; }
  // A pad press is not a "user gesture" to Chromium: without the autoplay flag a pad-only player gets no sound.
  HRESULT STDMETHODCALLTYPE get_AdditionalBrowserArguments (LPWSTR *v) override {
    WCHAR a[1024] = L"--autoplay-policy=no-user-gesture-required";
    if (debugging()) {   // ROAMER_ENGINE_FLAGS: extra Chromium flags for a test, e.g. another graphics backend on a PC that shows black
      lstrcatW(a, L" --remote-debugging-port=9333 ");
      int n = lstrlenW(a); DWORD got = GetEnvironmentVariableW(L"ROAMER_ENGINE_FLAGS", a + n, 900 - n);
      if (got >= DWORD(900 - n)) a[n] = 0;
    }
    return text(a, v);
  }
  HRESULT STDMETHODCALLTYPE get_TargetCompatibleBrowserVersion (LPWSTR *v) override { return text(L"100.0.1185.39", v); }   // the oldest runtime with everything used here
  HRESULT STDMETHODCALLTYPE get_Language (LPWSTR *v) override { *v = nullptr; return S_OK; }
  HRESULT STDMETHODCALLTYPE get_AllowSingleSignOnUsingOSPrimaryAccount (BOOL *v) override { *v = FALSE; return S_OK; }
  HRESULT STDMETHODCALLTYPE get_IsCustomCrashReportingEnabled (BOOL *v) override { *v = TRUE; return S_OK; }   // crash dumps stay on the PC: none go to Microsoft
  HRESULT STDMETHODCALLTYPE put_AdditionalBrowserArguments (LPCWSTR) override { return E_NOTIMPL; }
  HRESULT STDMETHODCALLTYPE put_TargetCompatibleBrowserVersion (LPCWSTR) override { return E_NOTIMPL; }
  HRESULT STDMETHODCALLTYPE put_Language (LPCWSTR) override { return E_NOTIMPL; }
  HRESULT STDMETHODCALLTYPE put_AllowSingleSignOnUsingOSPrimaryAccount (BOOL) override { return E_NOTIMPL; }
  HRESULT STDMETHODCALLTYPE put_IsCustomCrashReportingEnabled (BOOL) override { return E_NOTIMPL; }
};
static Options g_opts;

static void fail (LPCWSTR what, HRESULT hr) {
  WCHAR m[512];
  wsprintfW(m, L"The Roamer could not start.\n\n%s (error 0x%08lX)\n\nUpdating the \"Microsoft Edge WebView2 Runtime\" usually fixes this.", what, hr);
  MessageBoxW(g_wnd, m, TITLE, MB_ICONERROR);
  ExitProcess(1);
}

static void fit () { RECT r; if (g_ctl) { GetClientRect(g_wnd, &r); g_ctl->put_Bounds(r); } }

// Borderless, not HTML fullscreen: in HTML fullscreen Chromium takes Escape for itself, and Escape is the game's pause key.
static void setFull (bool on) {
  if (on == g_full) return;
  g_full = on;
  if (on) {
    MONITORINFO mi = { sizeof mi };
    GetWindowPlacement(g_wnd, &g_place);
    GetMonitorInfoW(MonitorFromWindow(g_wnd, MONITOR_DEFAULTTONEAREST), &mi);
    RECT m = mi.rcMonitor;
    SetWindowLongPtrW(g_wnd, GWL_STYLE, WS_POPUP | WS_VISIBLE | WS_CLIPCHILDREN);
    SetWindowPos(g_wnd, HWND_TOP, m.left, m.top, m.right - m.left, m.bottom - m.top, SWP_FRAMECHANGED);
  } else {
    SetWindowLongPtrW(g_wnd, GWL_STYLE, WS_OVERLAPPEDWINDOW | WS_VISIBLE | WS_CLIPCHILDREN);
    SetWindowPlacement(g_wnd, &g_place);
    SetWindowPos(g_wnd, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
  }
  WritePrivateProfileStringW(L"window", L"fullscreen", on ? L"1" : L"0", g_ini);
}

// Leaving the page fires `pagehide`, which is where the game autosaves and flushes the run log. Closing the control does not.
static void quit () {
  if (g_quitting) return;
  g_quitting = true;
  if (!g_web || FAILED(g_web->Navigate(L"about:blank"))) { DestroyWindow(g_wnd); return; }
  SetTimer(g_wnd, QUIT_TIMER, 3000, nullptr);   // a hung page still closes
}

static LRESULT CALLBACK proc (HWND w, UINT m, WPARAM wp, LPARAM lp) {
  switch (m) {
    case WM_SIZE:
      if (g_ctl) g_ctl->put_IsVisible(wp != SIZE_MINIMIZED);   // minimised = a hidden tab: the game autosaves and stops drawing
      if (wp != SIZE_MINIMIZED) fit();
      return 0;
    case WM_MOVE: if (g_ctl) g_ctl->NotifyParentWindowPositionChanged(); return 0;
    case WM_SETFOCUS: if (g_ctl) g_ctl->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC); return 0;   // no focus = no keys and no pad
    case WM_DPICHANGED: { RECT *r = (RECT *)lp; if (!g_full) SetWindowPos(w, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE); return 0; }
    case WM_DISPLAYCHANGE: if (g_full) { g_full = false; setFull(true); } return 0;   // the resolution changed under a borderless window
    case WM_GETMINMAXINFO: ((MINMAXINFO *)lp)->ptMinTrackSize = { 640, 400 }; return 0;
    case WM_SYSCOMMAND: if ((wp & 0xFFF0) == SC_KEYMENU) return 0; break;   // Alt must not open the window menu mid-drive
    case WM_CLOSE: quit(); return 0;
    case WM_QUERYENDSESSION: quit(); return TRUE;
    case WM_TIMER: if (wp == QUIT_TIMER) DestroyWindow(w); return 0;
    case WM_DESTROY: if (g_ctl) g_ctl->Close(); PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(w, m, wp, lp);
}

// The one thing added to the page: a "quit" item on the main menu (a fullscreen or pad player has no close button).
// `interactive` comes before the deferred module script, so the game wires it like every other menu button.
static const WCHAR INJECT[] =
  L"document.addEventListener('readystatechange', () => {"
  L"  const root = document.getElementById('mm-root');"
  L"  if (document.readyState !== 'interactive' || !root) return;"
  L"  const b = document.createElement('button'); b.id = 'mm-quit'; b.textContent = 'quit';"
  L"  b.addEventListener('mousedown', (e) => e.preventDefault());"
  L"  b.addEventListener('click', () => chrome.webview.postMessage('quit')); root.append(b) })";

static HRESULT onKey (ICoreWebView2Controller *, ICoreWebView2AcceleratorKeyPressedEventArgs *a) {
  COREWEBVIEW2_KEY_EVENT_KIND k; UINT vk; COREWEBVIEW2_PHYSICAL_KEY_STATUS s;
  a->get_KeyEventKind(&k); a->get_VirtualKey(&vk); a->get_PhysicalKeyStatus(&s);
  bool down = k == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || k == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN;
  bool alt = s.IsMenuKeyDown;
  if (vk == VK_F11 || (alt && vk == VK_RETURN)) { a->put_Handled(TRUE); if (down && !s.WasKeyDown) setFull(!g_full); }
  else if (alt && vk == VK_F4) { a->put_Handled(TRUE); if (down) PostMessageW(g_wnd, WM_CLOSE, 0, 0); }
  else if (alt && (vk == VK_LEFT || vk == VK_RIGHT)) a->put_Handled(TRUE);   // history back would drop the run
  return S_OK;
}

static HRESULT onController (HRESULT hr, ICoreWebView2Controller *ctl) {
  if (FAILED(hr) || !ctl) fail(L"The game view could not be created.", hr);
  g_ctl = ctl; ctl->AddRef();
  ctl->get_CoreWebView2(&g_web);
  EventRegistrationToken t;

  ICoreWebView2Controller2 *c2;
  if (QI(ctl, ICoreWebView2Controller2, c2)) c2->put_DefaultBackgroundColor({ 255, 0x11, 0x11, 0x11 });   // no white flash
  ctl->add_AcceleratorKeyPressed(CB(ICoreWebView2AcceleratorKeyPressedEventHandler, onKey), &t);

  // Everything that makes it a browser goes off. A setting an old runtime lacks is skipped.
  bool debug = debugging();
  ICoreWebView2Settings *s; g_web->get_Settings(&s);
  s->put_AreDefaultContextMenusEnabled(debug); s->put_AreDevToolsEnabled(debug);
  s->put_IsStatusBarEnabled(FALSE); s->put_IsZoomControlEnabled(FALSE);
  ICoreWebView2Settings3 *s3; if (QI(s, ICoreWebView2Settings3, s3)) s3->put_AreBrowserAcceleratorKeysEnabled(FALSE);
  ICoreWebView2Settings4 *s4; if (QI(s, ICoreWebView2Settings4, s4)) { s4->put_IsPasswordAutosaveEnabled(FALSE); s4->put_IsGeneralAutofillEnabled(FALSE); }
  ICoreWebView2Settings5 *s5; if (QI(s, ICoreWebView2Settings5, s5)) s5->put_IsPinchZoomEnabled(FALSE);
  ICoreWebView2Settings6 *s6; if (QI(s, ICoreWebView2Settings6, s6)) s6->put_IsSwipeNavigationEnabled(FALSE);
  ICoreWebView2Settings8 *s8; if (QI(s, ICoreWebView2Settings8, s8)) s8->put_IsReputationCheckingRequired(FALSE);   // no SmartScreen lookups

  g_web->add_WebMessageReceived(CB(ICoreWebView2WebMessageReceivedEventHandler, [](ICoreWebView2 *, ICoreWebView2WebMessageReceivedEventArgs *a) -> HRESULT {
    LPWSTR m = nullptr;
    if (SUCCEEDED(a->TryGetWebMessageAsString(&m)) && !lstrcmpW(m, L"quit")) quit();
    CoTaskMemFree(m); return S_OK;
  }), &t);
  g_web->add_NavigationStarting(CB(ICoreWebView2NavigationStartingEventHandler, [](ICoreWebView2 *, ICoreWebView2NavigationStartingEventArgs *a) -> HRESULT {
    LPWSTR u = nullptr; a->get_Uri(&u);
    if (!g_quitting && (!u || wcsncmp(u, ORIGIN, ARRAYSIZE(ORIGIN) - 1))) a->put_Cancel(TRUE);   // the game, and nothing else, in this window
    CoTaskMemFree(u); return S_OK;
  }), &t);
  g_web->add_NavigationCompleted(CB(ICoreWebView2NavigationCompletedEventHandler, [](ICoreWebView2 *, ICoreWebView2NavigationCompletedEventArgs *) -> HRESULT {
    if (g_quitting) PostMessageW(g_wnd, WM_TIMER, QUIT_TIMER, 0);
    return S_OK;
  }), &t);
  g_web->add_NewWindowRequested(CB(ICoreWebView2NewWindowRequestedEventHandler, [](ICoreWebView2 *, ICoreWebView2NewWindowRequestedEventArgs *a) -> HRESULT { return a->put_Handled(TRUE); }), &t);
  g_web->add_ProcessFailed(CB(ICoreWebView2ProcessFailedEventHandler, [](ICoreWebView2 *, ICoreWebView2ProcessFailedEventArgs *a) -> HRESULT {
    COREWEBVIEW2_PROCESS_FAILED_KIND k; a->get_ProcessFailedKind(&k);   // the GPU and helper processes restart by themselves
    if (k != COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED && k != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) return S_OK;
    if (!g_quitting) MessageBoxW(g_wnd, L"The game stopped unexpectedly. Your run saves itself as you play: start the game again to continue.", TITLE, MB_ICONERROR);
    ExitProcess(1);
  }), &t);
  // The run log saves one file per run (FEAT-242): straight to Downloads, with no browser bubble and no "allow several downloads?".
  ICoreWebView2_4 *w4;
  if (QI(g_web, ICoreWebView2_4, w4))
    w4->add_DownloadStarting(CB(ICoreWebView2DownloadStartingEventHandler, [](ICoreWebView2 *, ICoreWebView2DownloadStartingEventArgs *a) -> HRESULT { return a->put_Handled(TRUE); }), &t);
  g_web->add_PermissionRequested(CB(ICoreWebView2PermissionRequestedEventHandler, [](ICoreWebView2 *, ICoreWebView2PermissionRequestedEventArgs *a) -> HRESULT {
    COREWEBVIEW2_PERMISSION_KIND k; a->get_PermissionKind(&k);
    return a->put_State(k == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS ? COREWEBVIEW2_PERMISSION_STATE_ALLOW : COREWEBVIEW2_PERMISSION_STATE_DEFAULT);
  }), &t);

  ICoreWebView2_3 *w3; WCHAR game[MAX_PATH + 8];
  wsprintfW(game, L"%s\\game", g_dir);
  if (!QI(g_web, ICoreWebView2_3, w3)) fail(L"The WebView2 Runtime is too old.", E_NOINTERFACE);
  if (FAILED(hr = w3->SetVirtualHostNameToFolderMapping(HOST, game, COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS))) fail(L"The game files could not be opened.", hr);
  g_web->AddScriptToExecuteOnDocumentCreated(INJECT, nullptr);
  fit();
  g_web->Navigate(ORIGIN L"index.html");
  ctl->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
  return S_OK;
}

// Windows 11 always has the runtime and nearly every Windows 10 does. If not: Microsoft's own 2 MB installer, shipped beside us.
static void ensureRuntime () {
  LPWSTR v = nullptr;
  if (SUCCEEDED(GetAvailableCoreWebView2BrowserVersionString(nullptr, &v)) && v) { CoTaskMemFree(v); return; }
  if (MessageBoxW(nullptr, L"The Roamer needs the Microsoft Edge WebView2 Runtime, a free Windows component that is missing on this PC.\n\nInstall it now? It is downloaded from Microsoft.", TITLE, MB_OKCANCEL | MB_ICONINFORMATION) != IDOK) ExitProcess(1);
  WCHAR exe[MAX_PATH + 40]; wsprintfW(exe, L"%s\\MicrosoftEdgeWebview2Setup.exe", g_dir);
  SHELLEXECUTEINFOW x = {}; x.cbSize = sizeof x; x.fMask = SEE_MASK_NOCLOSEPROCESS; x.lpFile = exe; x.lpParameters = L"/install"; x.nShow = SW_SHOW;
  if (ShellExecuteExW(&x) && x.hProcess) WaitForSingleObject(x.hProcess, INFINITE);
  HRESULT hr = GetAvailableCoreWebView2BrowserVersionString(nullptr, &v);
  if (FAILED(hr) || !v) fail(L"The WebView2 Runtime is still missing.", hr);
}

int WINAPI wWinMain (HINSTANCE inst, HINSTANCE, LPWSTR cmd, int) {
  // Two copies would share one save slot and overwrite each other: the second only raises the first.
  CreateMutexW(nullptr, FALSE, L"TheRoamer.SingleInstance");
  if (GetLastError() == ERROR_ALREADY_EXISTS) {
    HWND w = FindWindowW(L"TheRoamer", nullptr);
    if (w) { if (IsIconic(w)) ShowWindow(w, SW_RESTORE); SetForegroundWindow(w); }
    return 0;
  }
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  GetModuleFileNameW(nullptr, g_dir, MAX_PATH); *wcsrchr(g_dir, L'\\') = 0;
  PWSTR local = nullptr;
  HRESULT hr = SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local);
  if (FAILED(hr)) fail(L"No folder to save in.", hr);
  wsprintfW(g_data, L"%s\\The Roamer", local); CreateDirectoryW(g_data, nullptr);
  wsprintfW(g_ini, L"%s\\window.ini", g_data);
  ensureRuntime();

  WNDCLASSW c = {}; c.lpfnWndProc = proc; c.hInstance = inst; c.lpszClassName = L"TheRoamer";
  c.hIcon = LoadIconW(inst, MAKEINTRESOURCEW(1)); c.hCursor = LoadCursorW(nullptr, IDC_ARROW); c.hbrBackground = CreateSolidBrush(RGB(0x11, 0x11, 0x11));
  RegisterClassW(&c);
  RECT area; SystemParametersInfoW(SPI_GETWORKAREA, 0, &area, 0);
  int aw = area.right - area.left, ah = area.bottom - area.top, h = ah * 3 / 4, w = h * 16 / 9 < aw ? h * 16 / 9 : aw;
  g_wnd = CreateWindowExW(0, c.lpszClassName, TITLE, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, area.left + (aw - w) / 2, area.top + (ah - h) / 2, w, h, nullptr, nullptr, inst, nullptr);
  ShowWindow(g_wnd, SW_SHOW);
  if (wcsstr(cmd, L"--fullscreen") || (!wcsstr(cmd, L"--windowed") && GetPrivateProfileIntW(L"window", L"fullscreen", 1, g_ini))) setFull(true);

  hr = CreateCoreWebView2EnvironmentWithOptions(nullptr, g_data, &g_opts, CB(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler, [](HRESULT hr, ICoreWebView2Environment *env) -> HRESULT {
    if (FAILED(hr) || !env) fail(L"The WebView2 Runtime did not start.", hr);
    g_env = env; env->AddRef();
    return env->CreateCoreWebView2Controller(g_wnd, CB(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler, onController));
  }));
  if (FAILED(hr)) fail(L"The WebView2 Runtime did not start.", hr);

  MSG m;
  while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
