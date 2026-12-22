// The one Windows SDK header WebView2.h wants that Zig's MinGW headers lack.
#pragma once
typedef struct EventRegistrationToken { __int64 value; } EventRegistrationToken;
