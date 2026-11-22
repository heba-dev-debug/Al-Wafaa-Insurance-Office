"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Note } from "@/components/Note";
import { subscribePush, testPush, unsubscribePush } from "@/lib/actions/push";

// «الإشعارات على هالجهاز» (D-48): turn notifications on for this phone or computer, try one,
// or turn them off. The browser asks the person first; nothing happens without that.
// On iPhone, notifications only work from the app added to the home screen (iOS 16.4+).

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

function b64url(buf: ArrayBuffer | null) {
  if (!buf) return "";
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function keyBytes(key: string) {
  const b64 = key.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((key.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "آيفون";
  if (/Android/.test(ua)) return "أندرويد";
  if (/Windows/.test(ua)) return "كمبيوتر ويندوز";
  if (/Mac/.test(ua)) return "ماك";
  return "جهاز";
}

export function PushSetup({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "secure" | "danger"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        setState("denied");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    if (!publicKey) return;
    setPending(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const res = await subscribePush({
        endpoint: sub.endpoint,
        p256dh: b64url(sub.getKey("p256dh")),
        auth: b64url(sub.getKey("auth")),
        device: deviceName(),
      });
      if (!res.ok) {
        setMessage({ tone: "danger", text: res.error.message });
        return;
      }
      setState("on");
      setMessage({ tone: "secure", text: "تفعّلت. كبسي «جرّبي إشعار» لتتأكدي إنه بيوصل." });
    } catch {
      setMessage({ tone: "danger", text: "ما قدرنا نفعّل الإشعارات على هالجهاز. جرّبي مرة ثانية." });
    } finally {
      setPending(false);
    }
  }

  async function turnOff() {
    setPending(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setPending(false);
    }
  }

  async function test() {
    setPending(true);
    setMessage(null);
    const res = await testPush();
    setPending(false);
    if (!res.ok) setMessage({ tone: "danger", text: res.error.message });
    else if (res.data.failed > 0 && res.data.sent === 0) setMessage({ tone: "danger", text: "ما وصل. وقّفي الإشعارات وفعّليها من جديد." });
    else setMessage({ tone: "secure", text: "انبعت. لازم يطلع إشعار خلال ثواني." });
  }

  if (!publicKey) {
    return <Note tone="info">الإشعارات لسا مش مجهّزة على السيرفر.</Note>;
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-muted">
        كل يوم الصبح بيوصلك إشعار فيه: رسائل الواتساب اللي لازم تنبعت، المتابعات المستحقة، الوثائق اللي قرّبت تنتهي، وإذا سعر الصرف لسا
        ما تأكّد. بدون أسماء زبائن.
      </p>
      {state === "loading" && <p className="m-0 text-muted">لحظة…</p>}
      {state === "unsupported" && <Note tone="warn">هالمتصفح ما بيدعم الإشعارات. جرّبي Chrome على أندرويد أو الكمبيوتر.</Note>}
      {state === "ios-install" && (
        <Note tone="info" title="على الآيفون: ضيفي التطبيق للشاشة الرئيسية أول">
          من Safari: كبسة المشاركة ⬆️ ← «إضافة إلى الشاشة الرئيسية». بعدين افتحي «الوفاء» من الأيقونة، وارجعي لهون وفعّلي الإشعارات.
          (لازم iOS 16.4 أو أحدث.)
        </Note>
      )}
      {state === "denied" && (
        <Note tone="warn" title="الإشعارات ممنوعة لهالموقع">
          اسمحيلها من إعدادات المتصفح (أو إعدادات الجوال ← الإشعارات ← الوفاء)، وبعدين حدّثي الصفحة.
        </Note>
      )}
      {(state === "off" || state === "on") && (
        <div className="flex flex-wrap items-center gap-2">
          {state === "off" ? (
            <Button variant="primary" pending={pending} onClick={turnOn}>
              فعّلي الإشعارات على هالجهاز
            </Button>
          ) : (
            <>
              <span className="font-medium text-ok">✓ الإشعارات مفعّلة على هالجهاز</span>
              <Button variant="secondary" pending={pending} onClick={test}>
                جرّبي إشعار
              </Button>
              <Button variant="danger" size="sm" pending={pending} onClick={turnOff}>
                وقّفي
              </Button>
            </>
          )}
        </div>
      )}
      {message && <Note tone={message.tone}>{message.text}</Note>}
    </div>
  );
}
