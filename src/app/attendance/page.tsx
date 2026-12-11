"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ScanFace,
  WifiOff,
  Camera,
  RefreshCw,
  ChevronLeft,
  ShieldCheck,
  MapPin,
  Clock,
  KeyRound,
  CloudUpload,
} from "lucide-react";
import { haversineDistance, toDateString } from "@/utils";
import { toast } from "sonner";

// ─────────────────────────────────────────
// Types
// ─────────────────────────────────────────

interface Site {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
}

interface Profile {
  employeeId: string;
  embedding: number[];
  name: string;
  employeeCode: string;
}

interface KioskConfig {
  id: string;
  name: string;
  timezone?: string;
  allowMultiplePunches: boolean;
  minimumPunchGapMinutes: number;
  autoCheckout: boolean;
  autoCheckoutTime: string;
  gracePeriodMinutes: number;
  lateAfterTime: string;
  faceMatchThreshold: number;
  faceMinSize?: number;
  attendanceFaceEnabled?: boolean;
  attendancePinFallbackEnabled?: boolean;
}

interface PunchResult {
  action: "check_in" | "check_out" | "already_checked_out";
  employee: { name: string; employeeCode: string };
  site: { name: string };
  faceScore: number;
  distanceMeters: number | null;
  locationMatched: boolean;
  latitude: number;
  longitude: number;
}

interface PendingPunch {
  clientEventId: string;
  employeeId: string;
  siteId: string | null;
  capturedAt: string;
  descriptor: number[];
  latitude?: number;
  longitude?: number;
  deviceInfo?: string;
  browser?: string;
  action: "check_in" | "check_out";
  status: "present" | "late";
  faceScore: number;
  employeeName: string;
  employeeCode: string;
  siteName: string;
}

interface LivenessCheckResult {
  verified: boolean;
  challengeType: "BLINK" | "HEAD_MOTION" | "MULTI_FRAME_VARIANCE";
  frameVariance: number;
  blinkDetected: boolean;
  faceCount: number;
}

type KioskMode = "FACE" | "PIN" | "RESULT" | "ERROR";
type CameraState = "STARTING" | "READY" | "DENIED" | "UNAVAILABLE" | "FACE_DETECTED" | "VERIFYING";

const ERROR_MESSAGES: Record<string, string> = {
  FACE_NOT_REGISTERED: "Face not recognized or not enrolled. Please try again or use your PIN.",
  LOW_CONFIDENCE: "Face verification failed confidence threshold. Please reposition or use PIN.",
  LIVENESS_FAILED: "Liveness check failed. Please blink or move your head slightly — photos are rejected.",
  OUTSIDE_GEOFENCE: "You are outside the permitted attendance site boundary.",
  DUPLICATE_PUNCH: "Attendance was already recorded within the minimum punch gap interval.",
  MULTIPLE_PUNCH_BLOCKED: "Multiple check-ins per day are disabled by your organization.",
  OFFLINE_PIN_PROHIBITED: "PIN verification requires an active internet connection.",
  RATE_LIMITED: "Too many recent punch attempts. Please wait a moment.",
  INVALID_KIOSK_TOKEN: "Kiosk session expired. Re-syncing kiosk credentials...",
  DEFAULT: "Identity verification failed. Please reposition your face or use PIN.",
};

// Self-hosted face-api weights (no external CDN SPOF)
let faceModelsPromise: Promise<typeof import("@vladmandic/face-api")> | null = null;
const FACE_MODEL_URL = "/models";

async function loadFaceModels() {
  if (!faceModelsPromise) {
    faceModelsPromise = import("@vladmandic/face-api").then(async (faceapi) => {
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_URL),
      ]);
      return faceapi;
    });
  }
  return faceModelsPromise;
}

function getFreshLocation() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Geolocation unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 10_000,
    });
  });
}

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes Eye Aspect Ratio (EAR) from 6 eye landmarks for active blink PAD.
 */
function computeEyeAspectRatio(eye: Array<{ x: number; y: number }>): number {
  if (eye.length < 6) return 0.3;
  const v1 = dist2D(eye[1], eye[5]);
  const v2 = dist2D(eye[2], eye[4]);
  const h = Math.max(1, dist2D(eye[0], eye[3]));
  return (v1 + v2) / (2 * h);
}

function checkFrameLighting(video: HTMLVideoElement, canvas: HTMLCanvasElement): number {
  const w = Math.min(video.videoWidth, 320);
  const h = Math.min(video.videoHeight, 240);
  if (!w || !h) return 128;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return 128;
  ctx.drawImage(video, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  let lumaSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    lumaSum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return lumaSum / (w * h);
}

function matchLocalEmbedding(descriptor: number[], profiles: Profile[], threshold = 0.6) {
  if (!profiles.length) return null;
  let best: { profile: Profile; distance: number } | null = null;
  for (const p of profiles) {
    if (!p.embedding || p.embedding.length !== descriptor.length) continue;
    let sum = 0;
    for (let i = 0; i < descriptor.length; i++) {
      const diff = descriptor[i] - p.embedding[i];
      sum += diff * diff;
    }
    const d = Math.sqrt(sum);
    if (!best || d < best.distance) best = { profile: p, distance: d };
  }
  if (best && best.distance <= threshold) {
    return {
      employeeId: best.profile.employeeId,
      name: best.profile.name,
      employeeCode: best.profile.employeeCode,
      score: Math.max(0, Math.min(1, 1 - best.distance)),
    };
  }
  return null;
}

function queueOfflinePunch(
  descriptor: number[],
  coords: { latitude?: number; longitude?: number },
  cachedProfiles: Profile[],
  sites: Site[],
  kioskConfig: KioskConfig | null
): PunchResult {
  const match = matchLocalEmbedding(descriptor, cachedProfiles, kioskConfig?.faceMatchThreshold ?? 0.6);
  if (!match) throw new Error("FACE_NOT_REGISTERED");

  const hasCoords = typeof coords.latitude === "number" && typeof coords.longitude === "number";
  const nearest =
    hasCoords && sites.length > 0
      ? sites
          .map((s) => ({
            site: s,
            distance: haversineDistance(coords.latitude!, coords.longitude!, s.latitude, s.longitude),
          }))
          .sort((a, b) => a.distance - b.distance)[0]
      : null;

  const matchedSite = nearest && nearest.distance <= nearest.site.radius ? nearest.site : null;

  const today = toDateString();
  const queue: PendingPunch[] = JSON.parse(localStorage.getItem("aura_pending_punches") || "[]");
  const existing = queue.find(
    (p) => p.employeeId === match.employeeId && p.capturedAt.startsWith(today)
  );

  let action: PunchResult["action"] = "check_in";
  if (existing?.action === "check_in") action = "check_out";
  else if (existing?.action === "check_out" && kioskConfig?.allowMultiplePunches === false) {
    action = "already_checked_out";
  }

  const [lh, lm] = (kioskConfig?.lateAfterTime || "09:15").split(":").map(Number);
  const grace = kioskConfig?.gracePeriodMinutes ?? 15;
  const now = new Date();
  const status: "present" | "late" =
    now.getHours() * 60 + now.getMinutes() > lh * 60 + lm + grace ? "late" : "present";

  if (action !== "already_checked_out") {
    queue.push({
      clientEventId: crypto.randomUUID(),
      employeeId: match.employeeId,
      siteId: matchedSite?.id ?? null,
      capturedAt: now.toISOString(),
      descriptor,
      latitude: coords.latitude,
      longitude: coords.longitude,
      deviceInfo: navigator.platform,
      browser: navigator.userAgent,
      action: action as "check_in" | "check_out",
      status,
      faceScore: match.score,
      employeeName: match.name,
      employeeCode: match.employeeCode,
      siteName: matchedSite?.name ?? "Offline Site",
    });
    localStorage.setItem("aura_pending_punches", JSON.stringify(queue));
  }

  return {
    action,
    employee: { name: match.name, employeeCode: match.employeeCode },
    site: { name: matchedSite?.name ?? "Queued Offline" },
    faceScore: match.score,
    distanceMeters: nearest?.distance ?? null,
    locationMatched: Boolean(matchedSite),
    latitude: coords.latitude ?? 0,
    longitude: coords.longitude ?? 0,
  };
}

// ─────────────────────────────────────────
// Main Kiosk Component
// ─────────────────────────────────────────

export default function AttendancePunchPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const autoTrackActiveRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Liveness tracking buffers across live frames
  const earHistoryRef = useRef<number[]>([]);
  const noseHistoryRef = useRef<Array<{ x: number; y: number }>>([]);
  const holdFramesRef = useRef<number>(0);

  const [isOnline, setIsOnline] = useState(() =>
    typeof window !== "undefined" ? navigator.onLine : true
  );
  const [mode, setMode] = useState<KioskMode>("FACE");
  const [cameraState, setCameraState] = useState<CameraState>("STARTING");
  const [liveHint, setLiveHint] = useState<string>("Position your face in the frame");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<PunchResult | null>(null);
  const [errorCode, setErrorCode] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [now, setNow] = useState(() => new Date());
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [deviceKeyInput, setDeviceKeyInput] = useState("");
  const [pendingCount, setPendingCount] = useState(() => {
    if (typeof window === "undefined") return 0;
    try {
      const cached = localStorage.getItem("aura_pending_punches");
      return cached ? JSON.parse(cached).length : 0;
    } catch {
      return 0;
    }
  });

  const [sites, setSites] = useState<Site[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("aura_kiosk_sites") || "[]");
    } catch {
      return [];
    }
  });
  const [cachedProfiles, setCachedProfiles] = useState<Profile[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("aura_kiosk_profiles") || "[]");
    } catch {
      return [];
    }
  });
  const [kioskConfig, setKioskConfig] = useState<KioskConfig | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem("aura_kiosk_config") || "null");
    } catch {
      return null;
    }
  });
  const [kioskToken, setKioskToken] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem("aura_kiosk_token");
    } catch {
      return null;
    }
  });

  // ── Kiosk Provisioning & Sync (/api/attendance/kiosk-sync) ──

  const syncKioskMetadata = useCallback(async (overrideDeviceKey?: string) => {
    if (typeof window === "undefined" || !navigator.onLine) return;
    setSyncing(true);
    try {
      const storedKey = overrideDeviceKey ?? localStorage.getItem("aura_kiosk_device_key");
      const headers: Record<string, string> = {};
      if (storedKey) {
        headers["x-kiosk-key"] = storedKey;
      }

      const res = await fetch("/api/attendance/kiosk-sync", { headers });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        if (overrideDeviceKey) {
          toast.error(json.message || "Invalid kiosk device key");
        }
        return;
      }

      const { kioskToken: newToken, config, sites: newSites, profiles } = json.data;
      if (overrideDeviceKey) {
        localStorage.setItem("aura_kiosk_device_key", overrideDeviceKey);
      }
      if (newToken) {
        localStorage.setItem("aura_kiosk_token", newToken);
        setKioskToken(newToken);
      }
      if (config) {
        localStorage.setItem("aura_kiosk_config", JSON.stringify(config));
        setKioskConfig(config);
      }
      if (Array.isArray(newSites)) {
        localStorage.setItem("aura_kiosk_sites", JSON.stringify(newSites));
        setSites(newSites);
      }
      if (Array.isArray(profiles)) {
        localStorage.setItem("aura_kiosk_profiles", JSON.stringify(profiles));
        setCachedProfiles(profiles);
      }
      if (overrideDeviceKey) {
        setShowProvisionModal(false);
        setDeviceKeyInput("");
        toast.success(`Kiosk synced with ${config?.name || "organization"}`);
      }
    } catch {
      // Offline or unreachable — continue with cached data
    } finally {
      setSyncing(false);
    }
  }, []);

  // ── Drain Offline Queue to /api/attendance/sync ──────────────

  const flushOfflineQueue = useCallback(async () => {
    if (typeof window === "undefined" || !navigator.onLine) return;
    let queue: PendingPunch[] = [];
    try {
      queue = JSON.parse(localStorage.getItem("aura_pending_punches") || "[]");
    } catch {
      return;
    }
    if (queue.length === 0) return;

    const batch = queue.slice(0, 50);
    const activeToken = localStorage.getItem("aura_kiosk_token") || kioskToken;

    try {
      const res = await fetch("/api/attendance/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kioskToken: activeToken || undefined,
          punches: batch.map((p) => ({
            clientEventId: p.clientEventId || crypto.randomUUID(),
            descriptor: p.descriptor,
            latitude: p.latitude,
            longitude: p.longitude,
            deviceInfo: p.deviceInfo,
            browser: p.browser,
            capturedAt: p.capturedAt,
          })),
        }),
      });
      if (res.ok) {
        const remaining = queue.slice(batch.length);
        localStorage.setItem("aura_pending_punches", JSON.stringify(remaining));
        setPendingCount(remaining.length);
        toast.success(`Synced ${batch.length} offline punch(es)`);
      }
    } catch {
      // Will retry next online cycle
    }
  }, [kioskToken]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void syncKioskMetadata().then(() => flushOfflineQueue());
    }, 0);
    return () => clearTimeout(timer);
  }, [syncKioskMetadata, flushOfflineQueue]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncKioskMetadata().then(() => flushOfflineQueue());
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncKioskMetadata, flushOfflineQueue]);

  // ── Camera controls ──────────────────────────────────────────

  const resetLivenessBuffers = useCallback(() => {
    earHistoryRef.current = [];
    noseHistoryRef.current = [];
    holdFramesRef.current = 0;
  }, []);

  const stopCamera = useCallback(() => {
    autoTrackActiveRef.current = false;
    resetLivenessBuffers();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("STARTING");
  }, [resetLivenessBuffers]);

  const startCamera = useCallback(async () => {
    if (streamRef.current) return;
    setCameraState("STARTING");
    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        }),
        loadFaceModels(),
      ]);

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState("READY");
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraState("DENIED");
      } else {
        setCameraState("UNAVAILABLE");
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (mode === "FACE") {
        void startCamera();
      } else {
        stopCamera();
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      if (mode !== "FACE") stopCamera();
    };
  }, [mode, startCamera, stopCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  // ── Helpers ──────────────────────────────────────────────────

  const resetToFace = useCallback(() => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    setResult(null);
    setErrorCode("");
    setErrorMsg("");
    setBusy(false);
    resetLivenessBuffers();
    setLiveHint("Position your face in the frame");
    setMode("FACE");
  }, [resetLivenessBuffers]);

  const triggerError = useCallback((code: string, customMsg?: string) => {
    const msg = customMsg || ERROR_MESSAGES[code] || ERROR_MESSAGES.DEFAULT;
    setErrorCode(code);
    setErrorMsg(msg);
    setMode("ERROR");
    setBusy(false);
  }, []);

  const showResult = useCallback(
    (res: PunchResult) => {
      setResult(res);
      setMode("RESULT");
      setBusy(false);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        resetToFace();
      }, 4000);
    },
    [resetToFace]
  );

  // ── Submit Punch ─────────────────────────────────────────────

  const submitPunchToServer = useCallback(
    async (payload: Record<string, unknown>) => {
      const activeToken = kioskToken || localStorage.getItem("aura_kiosk_token") || undefined;

      const res = await fetch("/api/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          kioskToken: activeToken,
          clientEventId: crypto.randomUUID(),
          capturedAt: new Date().toISOString(),
          deviceInfo: navigator.platform,
          browser: navigator.userAgent,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        const code =
          json.errors?.code || json.data?.errorCode || json.data?.flags?.[0] || "DEFAULT";
        if (code === "INVALID_KIOSK_TOKEN") {
          void syncKioskMetadata();
        }
        triggerError(code, json.message || json.data?.errorMessage);
        return;
      }

      const d = json.data;
      showResult({
        action: d.action === "CHECK_OUT" ? "check_out" : "check_in",
        employee: {
          name: d.employee?.name || "Employee",
          employeeCode: d.employee?.employeeCode || "",
        },
        site: { name: d.site?.name || "Verified Site" },
        faceScore: typeof d.faceScore === "number" ? d.faceScore : 1,
        distanceMeters: typeof d.gpsDistanceMeters === "number" ? d.gpsDistanceMeters : null,
        locationMatched: !(d.flags || []).includes("OUTSIDE_GEOFENCE"),
        latitude: (payload.latitude as number) || 0,
        longitude: (payload.longitude as number) || 0,
      });
    },
    [kioskToken, showResult, triggerError, syncKioskMetadata]
  );

  // ── Face Execution ───────────────────────────────────────────

  const executeFacePunch = useCallback(
    async (descriptor: number[], liveness: LivenessCheckResult) => {
      if (busy) return;
      setBusy(true);
      setCameraState("VERIFYING");

      try {
        let coords: { latitude?: number; longitude?: number } = {};
        try {
          const pos = await getFreshLocation();
          coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        } catch {
          // Allow server GeofenceStage to evaluate GPS_UNAVAILABLE cleanly
        }

        if (!isOnline) {
          const offlineRes = queueOfflinePunch(
            descriptor,
            coords,
            cachedProfiles,
            sites,
            kioskConfig
          );
          setPendingCount((c: number) => c + 1);
          toast.info("Saved offline — will sync automatically when reconnected");
          showResult(offlineRes);
          return;
        }

        await submitPunchToServer({
          authMethod: "FACE",
          descriptor,
          liveness,
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "DEFAULT";
        triggerError(message in ERROR_MESSAGES ? message : "DEFAULT");
      }
    },
    [busy, isOnline, cachedProfiles, sites, kioskConfig, showResult, submitPunchToServer, triggerError]
  );

  // ── Auto-Track Loop with Multi-Face Rejection + Active/Passive Liveness (PAD) ──

  useEffect(() => {
    if (mode !== "FACE" || (cameraState !== "READY" && cameraState !== "FACE_DETECTED") || busy) {
      autoTrackActiveRef.current = false;
      return;
    }

    autoTrackActiveRef.current = true;
    let frameTimer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (!autoTrackActiveRef.current || !videoRef.current || !videoRef.current.videoWidth) return;

      try {
        const faceapi = await loadFaceModels();
        if (!autoTrackActiveRef.current || !videoRef.current) return;

        // Multi-face detection + 68 landmarks + descriptor in one pass
        const detections = await faceapi
          .detectAllFaces(
            videoRef.current,
            new faceapi.SsdMobilenetv1Options({ minConfidence: 0.75 })
          )
          .withFaceLandmarks()
          .withFaceDescriptors();

        if (!autoTrackActiveRef.current) return;

        if (detections.length > 1) {
          resetLivenessBuffers();
          setCameraState("READY");
          setLiveHint("Multiple faces detected — only one person at a time");
          frameTimer = setTimeout(tick, 350);
          return;
        }

        if (detections.length === 1) {
          const det = detections[0];
          const minSize = kioskConfig?.faceMinSize ?? 110;
          if (det.detection.box.width < minSize) {
            resetLivenessBuffers();
            setCameraState("READY");
            setLiveHint("Move closer to the camera");
            frameTimer = setTimeout(tick, 300);
            return;
          }

          if (canvasRef.current) {
            const avgLuma = checkFrameLighting(videoRef.current, canvasRef.current);
            if (avgLuma < 45) {
              resetLivenessBuffers();
              setCameraState("READY");
              setLiveHint("Lighting too dark — improve ambient light");
              frameTimer = setTimeout(tick, 350);
              return;
            }
          }

          setCameraState("FACE_DETECTED");

          // Collect EAR & nose coordinates for live PAD
          const leftEar = computeEyeAspectRatio(det.landmarks.getLeftEye());
          const rightEar = computeEyeAspectRatio(det.landmarks.getRightEye());
          const avgEar = (leftEar + rightEar) / 2;
          const noseTip = det.landmarks.getNose()[3];

          earHistoryRef.current.push(avgEar);
          noseHistoryRef.current.push({ x: noseTip.x, y: noseTip.y });
          holdFramesRef.current += 1;

          if (holdFramesRef.current < 4) {
            setLiveHint("Hold steady & blink naturally for liveness verification...");
          } else {
            const ears = earHistoryRef.current;
            const earSpread = Math.max(...ears) - Math.min(...ears);
            const blinkDetected = Math.min(...ears) < 0.23 && earSpread > 0.035;

            const noses = noseHistoryRef.current;
            let maxDisp = 0;
            for (let i = 1; i < noses.length; i++) {
              const d = dist2D(noses[0], noses[i]);
              if (d > maxDisp) maxDisp = d;
            }
            const normalizedMotion = maxDisp / Math.max(1, det.detection.box.width);
            // Live humans exhibit natural blink or subtle micro-motion; static printed photo has ~0 variance
            const livenessVerified = blinkDetected || normalizedMotion >= 0.012;

            if (livenessVerified) {
              autoTrackActiveRef.current = false;
              const descriptor = Array.from(det.descriptor);
              await executeFacePunch(descriptor, {
                verified: true,
                challengeType: blinkDetected ? "BLINK" : "MULTI_FRAME_VARIANCE",
                frameVariance: Number(normalizedMotion.toFixed(4)),
                blinkDetected,
                faceCount: 1,
              });
              return;
            } else if (holdFramesRef.current >= 10) {
              autoTrackActiveRef.current = false;
              triggerError("LIVENESS_FAILED");
              return;
            } else {
              setLiveHint("Please blink or turn slightly to confirm liveness");
            }
          }
        } else {
          resetLivenessBuffers();
          setCameraState("READY");
          setLiveHint("Position your face in the frame");
        }
      } catch {
        // Ignore transient frame read error
      }

      if (autoTrackActiveRef.current) {
        frameTimer = setTimeout(tick, 260);
      }
    };

    frameTimer = setTimeout(tick, 300);
    return () => {
      autoTrackActiveRef.current = false;
      clearTimeout(frameTimer);
    };
  }, [mode, cameraState, busy, kioskConfig, executeFacePunch, resetLivenessBuffers, triggerError]);

  // ── PIN Fallback Execution ───────────────────────────────────

  const handlePinSubmit = async (employeeCode: string, pin: string) => {
    if (!isOnline) {
      triggerError("OFFLINE_PIN_PROHIBITED");
      return;
    }

    setBusy(true);
    try {
      let coords: { latitude?: number; longitude?: number } = {};
      try {
        const pos = await getFreshLocation();
        coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      } catch {
        // Proceed; server GeofenceStage evaluates GPS_UNAVAILABLE
      }

      await submitPunchToServer({
        authMethod: "PIN",
        employeeCode,
        pin,
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
    } catch {
      triggerError("DEFAULT");
    }
  };

  const formattedTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const formattedDate = now.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="min-h-screen bg-[#0a0a0c] text-zinc-100 flex flex-col justify-between select-none overflow-hidden font-sans">
      <canvas ref={canvasRef} className="hidden" />

      {/* Top Bar */}
      <header className="w-full px-6 py-4 flex items-center justify-between border-b border-zinc-900 bg-[#0a0a0c]/80 backdrop-blur-md z-20">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/20 text-white">
            <ScanFace className="size-5" />
          </div>
          <div>
            <span className="text-sm font-black tracking-tight text-white block leading-none">
              {kioskConfig?.name || "AURA KIOSK"}
            </span>
            <span className="text-[11px] font-medium text-zinc-500">
              Biometric Attendance Terminal
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {pendingCount > 0 && isOnline && (
            <button
              onClick={() => void flushOfflineQueue()}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-bold hover:bg-amber-500/20 cursor-pointer"
            >
              <CloudUpload className="size-3.5" /> Sync ({pendingCount})
            </button>
          )}

          <button
            onClick={() => setShowProvisionModal(true)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold cursor-pointer"
            title="Provision Kiosk Device Key"
          >
            <KeyRound className="size-3.5" />
            {kioskToken ? "Synced" : "Provision"}
          </button>

          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs font-semibold">
            {isOnline ? (
              <>
                <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-zinc-300">{syncing ? "Syncing..." : "Online"}</span>
              </>
            ) : (
              <>
                <WifiOff className="size-3.5 text-amber-500" />
                <span className="text-amber-400">Offline</span>
              </>
            )}
          </div>

          <div className="text-right hidden sm:block">
            <p className="text-sm font-bold text-white leading-none">{formattedTime}</p>
            <p className="text-[10px] text-zinc-500 font-medium mt-0.5">{formattedDate}</p>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 relative">
        {mode === "FACE" && (
          <FaceScanScreen
            videoRef={videoRef}
            cameraState={cameraState}
            liveHint={liveHint}
            onRetryCamera={startCamera}
            onSwitchToPin={() => setMode("PIN")}
            isOnline={isOnline}
            pendingCount={pendingCount}
            pinEnabled={kioskConfig?.attendancePinFallbackEnabled !== false}
          />
        )}

        {mode === "PIN" && (
          <PinScreen
            busy={busy}
            isOnline={isOnline}
            onSubmit={handlePinSubmit}
            onBack={() => setMode("FACE")}
          />
        )}

        {mode === "RESULT" && result && (
          <ResultScreen result={result} onContinue={resetToFace} />
        )}

        {mode === "ERROR" && (
          <ErrorScreen
            message={errorMsg}
            code={errorCode}
            onRetry={resetToFace}
            onPin={() => setMode("PIN")}
            showPinOption={isOnline && kioskConfig?.attendancePinFallbackEnabled !== false}
          />
        )}
      </main>

      {/* Provisioning Modal */}
      {showProvisionModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Provision Kiosk Device</h3>
            <p className="text-xs text-zinc-400">
              Enter the device key created in your organization settings, or click Sync using your active admin session.
            </p>
            <input
              type="password"
              value={deviceKeyInput}
              onChange={(e) => setDeviceKeyInput(e.target.value)}
              placeholder="aura_kiosk_..."
              className="w-full h-11 rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-sm text-white font-mono focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowProvisionModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void syncKioskMetadata(deviceKeyInput.trim() || undefined)}
                disabled={syncing}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {syncing ? "Syncing..." : "Sync Kiosk"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="w-full px-6 py-3 flex items-center justify-center text-[11px] text-zinc-600 border-t border-zinc-900/60 bg-[#0a0a0c]">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 text-zinc-500" />
          Self-hosted biometric AI · AES-256-GCM encrypted templates · Liveness &amp; multi-face protected
        </span>
      </footer>
    </div>
  );
}

// ─────────────────────────────────────────
// Sub-Screens
// ─────────────────────────────────────────

function FaceScanScreen({
  videoRef,
  cameraState,
  liveHint,
  onRetryCamera,
  onSwitchToPin,
  isOnline,
  pendingCount,
  pinEnabled,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraState: CameraState;
  liveHint: string;
  onRetryCamera: () => void;
  onSwitchToPin: () => void;
  isOnline: boolean;
  pendingCount: number;
  pinEnabled: boolean;
}) {
  const isError = cameraState === "DENIED" || cameraState === "UNAVAILABLE";
  const isDetecting = cameraState === "FACE_DETECTED";
  const isVerifying = cameraState === "VERIFYING";

  return (
    <div className="w-full max-w-md flex flex-col items-center gap-6 animate-in fade-in duration-300">
      <div className="relative w-full aspect-[4/5] sm:aspect-square max-w-[380px] rounded-[2.5rem] overflow-hidden bg-zinc-950 border border-zinc-800 shadow-2xl flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-500 ${
            cameraState === "STARTING" || isError ? "opacity-0" : "opacity-100"
          }`}
        />

        {cameraState === "STARTING" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <div className="size-10 rounded-full border-2 border-blue-500/30 border-t-blue-500 animate-spin" />
            <p className="text-xs font-semibold tracking-wide text-zinc-500">
              Loading self-hosted biometric models...
            </p>
          </div>
        )}

        {isError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-4 bg-zinc-950">
            <div className="size-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
              <Camera className="size-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {cameraState === "DENIED" ? "Camera Permission Required" : "Camera Not Available"}
              </h2>
              <p className="text-xs text-zinc-400 mt-1 max-w-xs mx-auto leading-relaxed">
                {cameraState === "DENIED"
                  ? "Allow camera access in your browser settings to use biometric verification."
                  : "Unable to connect to the webcam. Check device hardware or use PIN fallback."}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 w-full max-w-xs pt-2">
              {cameraState === "UNAVAILABLE" && (
                <button
                  onClick={onRetryCamera}
                  className="w-full py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="size-3.5" /> Retry Camera
                </button>
              )}
              {cameraState === "DENIED" && (
                <button
                  onClick={() => window.location.reload()}
                  className="w-full py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  Reload Page
                </button>
              )}
            </div>
          </div>
        )}

        {!isError && cameraState !== "STARTING" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`w-[70%] h-[76%] rounded-[48%] border-[3px] transition-all duration-300 shadow-[0_0_0_9999px_rgba(10,10,12,0.55)] ${
                isVerifying
                  ? "border-blue-400 scale-[1.02] shadow-[0_0_40px_rgba(59,130,246,0.3)]"
                  : isDetecting
                    ? "border-emerald-400 scale-[1.01] shadow-[0_0_30px_rgba(52,211,153,0.25)]"
                    : "border-white/40"
              }`}
            />
          </div>
        )}
      </div>

      <div className="text-center space-y-2 h-14 flex flex-col justify-center">
        <p
          className={`text-sm font-bold tracking-tight transition-colors ${
            isVerifying
              ? "text-blue-400 animate-pulse"
              : isDetecting
                ? "text-emerald-400"
                : "text-white"
          }`}
        >
          {isVerifying
            ? "Verifying identity..."
            : isError
              ? "Camera unavailable"
              : liveHint}
        </p>

        {pinEnabled && (
          <div className="flex items-center justify-center gap-2">
            <span className="text-xs text-zinc-500">Having trouble?</span>
            <button
              onClick={onSwitchToPin}
              className="text-xs font-bold text-blue-400 hover:text-blue-300 transition-colors underline-offset-2 hover:underline cursor-pointer"
            >
              Use PIN
            </button>
          </div>
        )}
      </div>

      {!isOnline && pendingCount > 0 && (
        <div className="px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-bold flex items-center gap-2">
          <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
          {pendingCount} offline {pendingCount === 1 ? "punch" : "punches"} queued locally
        </div>
      )}
    </div>
  );
}

function PinScreen({
  busy,
  isOnline,
  onSubmit,
  onBack,
}: {
  busy: boolean;
  isOnline: boolean;
  onSubmit: (code: string, pin: string) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<"CODE" | "PIN">("CODE");
  const [employeeCode, setEmployeeCode] = useState("");
  const [pin, setPin] = useState("");
  const MAX_PIN = 8;

  const pressDigit = (digit: string) => {
    if (step === "PIN" && pin.length < MAX_PIN) setPin((p) => p + digit);
  };

  const backspace = () => {
    if (step === "PIN") setPin((p) => p.slice(0, -1));
  };

  const handleNext = () => {
    if (step === "CODE" && employeeCode.trim()) setStep("PIN");
    else if (step === "PIN" && pin.length >= 4) onSubmit(employeeCode.trim(), pin);
  };

  return (
    <div className="w-full max-w-sm flex flex-col items-center gap-6 animate-in fade-in duration-200">
      <button
        onClick={onBack}
        className="self-start flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition-colors cursor-pointer"
      >
        <ChevronLeft className="size-4" /> Return to Face Scanner
      </button>

      <div className="text-center">
        <h2 className="text-xl font-black text-white tracking-tight">
          {step === "CODE" ? "Enter Employee Code" : "Enter PIN"}
        </h2>
        {step === "PIN" && (
          <div className="flex items-center justify-center gap-2 mt-1">
            <span className="text-xs text-zinc-400">
              Code: <strong className="text-white font-mono">{employeeCode}</strong>
            </span>
            <button
              onClick={() => {
                setStep("CODE");
                setPin("");
              }}
              className="text-[11px] font-bold text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Change
            </button>
          </div>
        )}
      </div>

      {step === "CODE" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleNext();
          }}
          className="w-full space-y-4"
        >
          <input
            type="text"
            autoFocus
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
            placeholder="e.g. EMP-001"
            className="w-full h-16 rounded-2xl border border-zinc-800 bg-zinc-950 px-6 text-center text-2xl font-mono tracking-widest font-bold text-white placeholder:text-zinc-700 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={busy || !employeeCode.trim()}
            className="w-full h-14 rounded-2xl bg-blue-600 hover:bg-blue-500 text-base font-extrabold text-white transition-all disabled:opacity-30 cursor-pointer"
          >
            Continue to PIN
          </button>
        </form>
      ) : (
        <>
          <div className="w-full h-16 rounded-2xl border border-zinc-800 bg-zinc-950 flex items-center justify-center px-6 shadow-inner">
            <span className="text-3xl tracking-[0.5em] font-black text-white">
              {pin ? (
                "•".repeat(pin.length)
              ) : (
                <span className="text-zinc-700 text-sm tracking-normal font-sans font-medium">
                  Enter 4-8 Digit PIN
                </span>
              )}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 w-full">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <button
                key={d}
                onClick={() => pressDigit(d)}
                disabled={busy}
                className="h-14 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-xl font-extrabold text-white transition-all active:scale-95 disabled:opacity-40 shadow-sm cursor-pointer"
              >
                {d}
              </button>
            ))}
            <button
              onClick={backspace}
              disabled={busy}
              className="h-14 rounded-2xl bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 text-sm font-bold text-zinc-400 hover:text-rose-400 transition-all active:scale-95 disabled:opacity-40 flex items-center justify-center cursor-pointer"
            >
              ⌫ Back
            </button>
            <button
              onClick={() => pressDigit("0")}
              disabled={busy}
              className="h-14 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-xl font-extrabold text-white transition-all active:scale-95 disabled:opacity-40 shadow-sm cursor-pointer"
            >
              0
            </button>
            <button
              onClick={handleNext}
              disabled={busy || pin.length < 4}
              className="h-14 rounded-2xl bg-blue-600 hover:bg-blue-500 border border-blue-500 text-base font-extrabold text-white transition-all active:scale-95 disabled:opacity-30 shadow-lg shadow-blue-900/30 flex items-center justify-center cursor-pointer"
            >
              {busy ? "..." : "Submit"}
            </button>
          </div>
        </>
      )}

      {!isOnline && (
        <p className="text-xs font-semibold text-amber-400 text-center">
          PIN verification requires an active internet connection.
        </p>
      )}
    </div>
  );
}

function ResultScreen({ result, onContinue }: { result: PunchResult; onContinue: () => void }) {
  const isIn = result.action === "check_in";
  const isOut = result.action === "check_out";
  const label = isIn ? "Checked In" : isOut ? "Checked Out" : "Already Recorded";
  const themeColor = isIn ? "text-emerald-400" : isOut ? "text-blue-400" : "text-amber-400";
  const themeBg = isIn
    ? "bg-emerald-500/10 border-emerald-500/20"
    : isOut
      ? "bg-blue-500/10 border-blue-500/20"
      : "bg-amber-500/10 border-amber-500/20";

  return (
    <div className="w-full max-w-sm flex flex-col items-center gap-6 text-center animate-in fade-in zoom-in-95 duration-200">
      <div className={`size-24 rounded-3xl ${themeBg} border flex items-center justify-center shadow-xl`}>
        <span className={`text-5xl font-black ${themeColor}`}>✓</span>
      </div>

      <div>
        <span
          className={`text-xs font-extrabold uppercase tracking-widest px-3 py-1 rounded-full border ${themeBg} ${themeColor}`}
        >
          Attendance Recorded
        </span>
        <h1 className={`text-3xl font-black tracking-tight mt-3 ${themeColor}`}>{label}</h1>
      </div>

      <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 w-full space-y-2">
        <p className="text-xl font-extrabold text-white">{result.employee.name}</p>
        <p className="text-xs font-mono text-zinc-400">ID: {result.employee.employeeCode}</p>
        <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
          <span className="flex items-center gap-1">
            <MapPin className="size-3 text-zinc-500" /> {result.site.name}
          </span>
          <span className="flex items-center gap-1 font-semibold text-zinc-200">
            <Clock className="size-3 text-zinc-500" />{" "}
            {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </div>

      <button
        onClick={onContinue}
        className="w-full py-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-white transition-colors cursor-pointer"
      >
        Next Employee
      </button>

      <p className="text-[11px] text-zinc-600">Resetting scanner automatically in 4s...</p>
    </div>
  );
}

function ErrorScreen({
  message,
  code,
  onRetry,
  onPin,
  showPinOption,
}: {
  message: string;
  code: string;
  onRetry: () => void;
  onPin: () => void;
  showPinOption: boolean;
}) {
  return (
    <div className="w-full max-w-sm flex flex-col items-center gap-6 text-center animate-in fade-in duration-200">
      <div className="size-20 rounded-3xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shadow-xl">
        <span className="text-3xl font-black">!</span>
      </div>

      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">Verification Needed</h2>
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{message}</p>
        {code && code !== "DEFAULT" && (
          <p className="text-[11px] font-mono text-zinc-600 mt-1">Code: {code}</p>
        )}
      </div>

      <div className="flex flex-col gap-3 w-full">
        <button
          onClick={onRetry}
          className="w-full py-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-white transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          <RefreshCw className="size-3.5" /> Try Face Scan Again
        </button>

        {showPinOption && (
          <button
            onClick={onPin}
            className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white shadow-lg shadow-blue-900/30 transition-colors cursor-pointer"
          >
            Use Employee PIN
          </button>
        )}
      </div>
    </div>
  );
}
