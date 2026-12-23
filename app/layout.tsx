import type React from "react"
import { Suspense } from "react"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import "./globals.css"
import UpdateAvailableBanner from "@/components/update-available"
import SonnerProvider from "@/components/sonner-provider"
import MobilePreviewWrapper from "@/components/mobile-preview-wrapper"
import { ThemeProvider } from "@/components/theme-provider"
import MotionProvider from "@/components/motion-provider"
import PortraitLock from "@/components/portrait-lock"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"

// One variable font file (Google Sans Flex, latin, width 75–125, weight
// 400–700), declared three times. A declaration with a single `font-stretch`
// pins the width axis, so `--font-display` is always the wide cut and
// `--font-label` always the condensed one, without a font-stretch at every use.
const aktSans = localFont({
  src: "./fonts/GoogleSansFlex.woff2",
  variable: "--font-akt-sans",
  weight: "400 700",
  declarations: [{ prop: "font-stretch", value: "75% 125%" }],
})
const aktDisplay = localFont({
  src: "./fonts/GoogleSansFlex.woff2",
  variable: "--font-akt-display",
  // Starts at 500: numerals are read from arm's length, and 400 is too thin.
  weight: "500 700",
  declarations: [{ prop: "font-stretch", value: "110%" }],
})
const aktLabel = localFont({
  src: "./fonts/GoogleSansFlex.woff2",
  variable: "--font-akt-label",
  weight: "400 700",
  declarations: [{ prop: "font-stretch", value: "80%" }],
})

// Added PWA metadata and viewport configuration
export const metadata: Metadata = {
  title: "Akt",
  description: "Track workouts, monitor progress, and hit new PRs",
  generator: "v0.app",
  applicationName: "Akt",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Akt",
  },
  formatDetection: {
    telephone: false,
  },
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/akt-app-icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // viewport-fit=cover lets env(safe-area-inset-*) report real values so the
  // chrome can clear the Dynamic Island and the home indicator.
  viewportFit: "cover",
  themeColor: "#000000",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={`${aktSans.variable} ${aktDisplay.variable} ${aktLabel.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/akt-app-icon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <MotionProvider>
            <PortraitLock>
              <Suspense fallback={children}>
                <MobilePreviewWrapper>{children}</MobilePreviewWrapper>
              </Suspense>
              <SonnerProvider />
              <UpdateAvailableBanner />
            </PortraitLock>
          </MotionProvider>
          <Analytics />
          <SpeedInsights />
        </ThemeProvider>
      </body>
    </html>
  )
}
