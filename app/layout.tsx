import type React from "react"
import type { Metadata } from "next"
import { Geist, Geist_Mono, Orbitron } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import "./globals.css"

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" })
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" })
const orbitron = Orbitron({ subsets: ["latin"], weight: ["400", "700", "900"], variable: "--font-orbitron" })

export const metadata: Metadata = {
  title: "PREDICTIVE - Adaptive Resonance Simulator",
  description: "Don't react. Anticipate. An adaptive resonance simulator exploring predictive anticipatory activity.",
  icons: {
    icon: "/favicon.ico",
  },
  openGraph: {
    title: "PREDICTIVE - Adaptive Resonance Simulator",
    description: "Don't react. Anticipate. An adaptive resonance simulator exploring predictive anticipatory activity.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PREDICTIVE - Adaptive Resonance Simulator",
    description: "Don't react. Anticipate.",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className={`${geist.variable} ${geistMono.variable} ${orbitron.variable} font-sans antialiased`}>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
