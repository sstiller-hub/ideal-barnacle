"use client"

import { Toaster } from "sonner"

export default function SonnerProvider() {
  return (
    <Toaster
      position="top-center"
      mobileOffset={{
        top: "calc(16px + env(safe-area-inset-top, 0px))",
        left: "calc(16px + var(--safe-left))",
        right: "calc(16px + var(--safe-right))",
      }}
    />
  )
}
