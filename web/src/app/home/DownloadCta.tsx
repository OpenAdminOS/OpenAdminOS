"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { buttonPrimary } from "../ui";
import { ArrowIcon } from "./icons";

type Platform = "macos" | "windows" | "linux";

/** A desktop OS with an installer, a device that cannot run the app, or not known yet. */
type Detected = Platform | "unsupported" | null;

const LABELS: Record<Platform, string> = {
  macos: "Download for macOS",
  windows: "Download for Windows",
  linux: "Download for Linux",
};

function detectPlatform(): Detected {
  const ua = navigator.userAgent;
  // Phones and tablets first: iOS reports "like Mac OS X", Android reports
  // Linux, and iPadOS in desktop mode reports Macintosh with touch points.
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return "unsupported";
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return "unsupported";
  if (/CrOS/i.test(ua)) return "unsupported";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux|X11/i.test(ua)) return "linux";
  return null;
}

/**
 * Primary download button. The server render (and the no-JavaScript page)
 * links to /download, which lists every installer, so nobody gets a build for
 * the wrong OS. After hydration a recognized desktop OS gets its installer
 * directly; phones, tablets, and ChromeOS are told this is a desktop app.
 */
export function DownloadCta({
  urls,
  className = "",
  centered = false,
  children,
}: {
  urls: Record<Platform, string>;
  className?: string;
  /** Center the buttons and the desktop-only note, for centered sections. */
  centered?: boolean;
  /** Further actions shown right after the download button. */
  children?: ReactNode;
}) {
  const row = `flex flex-wrap items-center gap-3${centered ? " justify-center" : ""}`;

  const [platform, setPlatform] = useState<Detected>(null);

  useEffect(() => {
    setPlatform(detectPlatform());
  }, []);

  if (platform === "unsupported") {
    return (
      <div className={className}>
        <div className={row}>
          <Link href="/download" className={`${buttonPrimary} h-12 px-5 text-[15px] max-[365px]:px-3`}>
            Downloads
          </Link>
          {children}
        </div>
        <p className="mt-4 text-sm text-brand-muted">Desktop app for Windows, macOS, and Linux.</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className={row}>
        {platform ? (
          <a href={urls[platform]} className={`${buttonPrimary} h-12 px-5 text-[15px] max-[365px]:px-3`}>
            <PlatformIcon platform={platform} />
            {LABELS[platform]}
          </a>
        ) : (
          <Link href="/download" className={`${buttonPrimary} h-12 px-5 text-[15px] max-[365px]:px-3`}>
            Download
          </Link>
        )}
        {children}
      </div>
      <Link
        href="/download"
        className="mt-4 inline-flex items-center gap-2 text-sm text-brand-muted hover:text-brand-ink hover:underline"
      >
        All platforms and checksums <ArrowIcon />
      </Link>
    </div>
  );
}

function PlatformIcon({ platform }: { platform: Platform }) {
  if (platform === "windows") {
    return (
      <svg aria-hidden viewBox="0 0 448 512" className="h-4 w-4 fill-current">
        <path d="M0 93.7l183.6-25.3v177.4H0V93.7zm0 324.6l183.6 25.3V268.4H0v149.9zm203.8 28L448 480V268.4H203.8v177.9zm0-380.6v180.1H448V32L203.8 65.7z" />
      </svg>
    );
  }
  if (platform === "linux") {
    return (
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="4" width="18" height="14" rx="2.5" />
        <path d="m7 9 3 2.5L7 14M12.5 14H17" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 384 512" className="h-4 w-4 fill-current">
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zM256.6 105.8c30.3-36 27.6-68.8 26.7-80.6-26.8 1.6-57.8 18.3-75.5 38.8-19.5 22-31 49.2-28.5 80 29 2.2 55.5-12.7 77.3-38.2z" />
    </svg>
  );
}
