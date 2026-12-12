"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ensureSession, getAccount } from "@/lib/api";
import type { Account, LatLng } from "@/lib/types";
import MapView from "@/components/MapView";
import styles from "./page.module.css";

type Screen = "checking" | "prompt" | "requesting" | "denied" | "error" | "session-error" | "ready";

export default function Home() {
  const [screen, setScreen] = useState<Screen>("checking");
  const [position, setPosition] = useState<LatLng | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [account, setAccount] = useState<Account | null>(null);
  const sessionPromise = useRef<Promise<void> | null>(null);

  const requestLocation = useCallback((isActive: () => boolean = () => true) => {
    if (!navigator.geolocation) {
      setScreen("error");
      return;
    }
    setScreen("requesting");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!isActive()) return;
        setPosition({ lat: coords.latitude, lng: coords.longitude });
        setScreen("ready");
      },
      (error) => {
        if (!isActive()) return;
        setScreen(error.code === error.PERMISSION_DENIED ? "denied" : "error");
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  }, []);

  useEffect(() => {
    let active = true;
    sessionPromise.current ??= ensureSession();
    void sessionPromise.current.then(async () => {
      if (!active) return;
      const currentAccount = await getAccount();
      if (!active) return;
      setAccount(currentAccount);
      if (!navigator.permissions?.query) {
        setScreen("prompt");
        return;
      }
      void navigator.permissions.query({ name: "geolocation" }).then(
        ({ state }) => {
          if (!active) return;
          if (state === "denied") setScreen("denied");
          else if (state === "granted") requestLocation(() => active);
          else setScreen("prompt");
        },
        () => active && setScreen("prompt"),
      );
    }).catch((error: unknown) => {
      if (!active) return;
      setSessionError(error instanceof Error ? error.message : "Could not start your session.");
      setScreen("session-error");
    });

    return () => {
      active = false;
    };
  }, [requestLocation]);

  const refreshAccount = useCallback(async () => setAccount(await getAccount()), []);

  if (screen === "ready" && position && account) return <MapView center={position} account={account} refreshAccount={refreshAccount} />;

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <div className={styles.brand}><span className={styles.brandMark}>R</span><span>RIGHT THERE</span></div>
        <div className={styles.pin} aria-hidden="true"><span /></div>

        {screen === "checking" && (
          <>
            <p className={styles.eyebrow}>ONE MOMENT</p>
            <h1>Getting things ready</h1>
            <p className={styles.copy}>We’re setting up your parking session.</p>
          </>
        )}
        {(screen === "prompt" || screen === "requesting") && (
          <>
            <p className={styles.eyebrow}>START WITH YOUR LOCATION</p>
            <h1>Find parking right there.</h1>
            <p className={styles.copy}>Your location helps us show nearby open spots and remember where you parked.</p>
            <button className={styles.button} onClick={() => requestLocation()} disabled={screen === "requesting"}>
              {screen === "requesting" ? "Checking location…" : "Use my location"}
            </button>
            <p className={styles.privacy}>Your location is used to power the parking map.</p>
          </>
        )}
        {screen === "denied" && (
          <>
            <p className={styles.eyebrow}>LOCATION IS OFF</p>
            <h1>Turn on location to continue.</h1>
            <p className={styles.copy}>Right There needs your location to find parking near you.</p>
            <ol className={styles.steps}>
              <li>Open this site’s permissions from your browser’s address bar.</li>
              <li>Set Location to Allow, then reload this page.</li>
            </ol>
            <button className={styles.buttonSecondary} onClick={() => requestLocation()}>Check again</button>
          </>
        )}
        {screen === "error" && (
          <>
            <p className={styles.eyebrow}>CAN’T FIND YOUR LOCATION</p>
            <h1>Check your location settings.</h1>
            <p className={styles.copy}>Make sure location services are on, then try again.</p>
            <button className={styles.button} onClick={() => requestLocation()}>Try again</button>
          </>
        )}
        {screen === "session-error" && (
          <>
            <p className={styles.eyebrow}>SESSION SETUP</p>
            <h1>We couldn’t start your session.</h1>
            <p className={styles.copy}>{sessionError} Check your Supabase settings, then reload this page.</p>
          </>
        )}
      </section>
      <p className={styles.footer}>PARKING, FOUND.</p>
    </main>
  );
}
