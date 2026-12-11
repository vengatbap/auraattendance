"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  Images,
  LoaderCircle,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

// Self-hosted face-api weights (eliminates external GitHub Pages CDN SPOF)
const FACE_MODEL_URL = "/models";
const MIN_FACE_BOX_WIDTH = 110;
const MIN_LUMA_THRESHOLD = 45;
const MAX_INTRA_SAMPLE_DISTANCE = 0.55;

const CAPTURE_STEPS = [
  { key: "FRONT", title: "Look straight", detail: "Center your face and keep a neutral expression." },
  { key: "LEFT", title: "Turn slightly left", detail: "Turn gently left while keeping both eyes visible." },
  { key: "RIGHT", title: "Turn slightly right", detail: "Turn gently right inside the oval guide." },
  { key: "UP", title: "Lift your chin", detail: "A small upward tilt is enough." },
  { key: "NEUTRAL", title: "Final neutral pose", detail: "Look straight ahead for the final sample." },
] as const;

type FaceApi = typeof import("@vladmandic/face-api");
let faceModelsPromise: Promise<FaceApi> | null = null;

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

function euclidean(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

interface FaceSample {
  image: string;
  descriptor: number[];
}

interface ExistingProfileInfo {
  id: string;
  version: number;
  modelVersion: string;
  createdAt: string;
}

interface FaceRegistrationProps {
  employeeId: string;
  employeeName?: string;
  employeeCode?: string;
  onSuccess?: () => void;
}

export function FaceRegistration({
  employeeId,
  employeeName,
  employeeCode,
  onSuccess,
}: FaceRegistrationProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [samples, setSamples] = useState<FaceSample[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [existingProfile, setExistingProfile] = useState<ExistingProfileInfo | null>(null);
  const [error, setError] = useState("");

  const loadExistingStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/faces/register?employeeId=${encodeURIComponent(employeeId)}`);
      if (!res.ok) return;
      const json = await res.json();
      if (json.data?.enrolled && json.data?.profile) {
        setExistingProfile(json.data.profile);
      } else {
        setExistingProfile(null);
      }
    } catch {
      // Non-blocking status check
    }
  }, [employeeId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadExistingStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadExistingStatus]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  async function startCamera() {
    setError("");
    setRegistered(false);
    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        }),
        loadFaceModels().then(() => setModelsReady(true)),
      ]);

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Camera permission was denied. Please allow camera access in your browser."
          : "Camera access or local face recognition models failed to initialize.";
      setError(msg);
    }
  }

  async function captureSample() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || !modelsReady) return;

    setCapturing(true);
    setError("");
    try {
      const faceapi = await loadFaceModels();
      // Multi-face detection: reject frames with >1 face to prevent biometric contamination
      const detections = await faceapi
        .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.7 }))
        .withFaceLandmarks()
        .withFaceDescriptors();

      if (detections.length === 0) {
        throw new Error("No clear face detected. Improve lighting and face the camera.");
      }
      if (detections.length > 1) {
        throw new Error("Multiple faces detected in frame. Ensure only the employee is visible.");
      }

      const detection = detections[0];
      const box = detection.detection.box;
      if (box.width < MIN_FACE_BOX_WIDTH || box.height < MIN_FACE_BOX_WIDTH) {
        throw new Error("Face is too far from camera. Move closer so your face fills the guide.");
      }

      // Check landmark quality and pose consistency
      const landmarks = detection.landmarks;
      const nose = landmarks.getNose()[3];
      const leftEye = landmarks.getLeftEye()[0];
      const rightEye = landmarks.getRightEye()[3];
      const eyeSpan = Math.max(1, Math.abs(rightEye.x - leftEye.x));
      const noseOffsetRatio = (nose.x - (leftEye.x + rightEye.x) / 2) / eyeSpan;
      const stepKey = CAPTURE_STEPS[Math.min(samples.length, CAPTURE_STEPS.length - 1)].key;

      if (stepKey === "FRONT" || stepKey === "NEUTRAL") {
        if (Math.abs(noseOffsetRatio) > 0.35) {
          throw new Error("Please look straight ahead for this capture step.");
        }
      }

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Unable to capture this frame.");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      const pixels = imageData.data;
      let lumaSum = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        lumaSum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      }
      const avgLuma = lumaSum / (canvas.width * canvas.height);
      if (avgLuma < MIN_LUMA_THRESHOLD) {
        throw new Error(
          `Lighting is too dark (${Math.round(avgLuma)}/255). Please move to a brighter environment.`
        );
      }

      const newDescriptor = Array.from(detection.descriptor);

      // Intra-sample identity consistency check: prevent averaging two different people
      if (samples.length > 0) {
        const distFromFirst = euclidean(samples[0].descriptor, newDescriptor);
        if (distFromFirst > MAX_INTRA_SAMPLE_DISTANCE) {
          throw new Error(
            "Captured sample does not match the initial face. Ensure the same employee stays in frame."
          );
        }
      }

      setSamples((current) => [
        ...current,
        {
          image: canvas.toDataURL("image/jpeg", 0.85),
          descriptor: newDescriptor,
        },
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Capture failed.");
    } finally {
      setCapturing(false);
    }
  }

  function removeSample(index: number) {
    setSamples((current) => current.filter((_, sampleIndex) => sampleIndex !== index));
    setRegistered(false);
  }

  async function registerFace() {
    if (samples.length < CAPTURE_STEPS.length) {
      setError(`Capture all ${CAPTURE_STEPS.length} face angles before registering.`);
      return;
    }

    setRegistering(true);
    setError("");
    try {
      const averaged = samples[0].descriptor.map(
        (_, index) =>
          samples.reduce((sum, sample) => sum + sample.descriptor[index], 0) / samples.length
      );
      // L2 re-normalize averaged centroid descriptor for consistent Euclidean matching
      const descriptor = l2Normalize(averaged);

      const response = await fetch("/api/faces/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId,
          descriptor,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || data.error || "Failed to register face.");
      }

      setRegistered(true);
      stopCamera();
      await loadExistingStatus();
      toast.success("Biometric face profile enrolled and encrypted");
      onSuccess?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to register face.");
    } finally {
      setRegistering(false);
    }
  }

  async function revokeFaceProfile() {
    setRevoking(true);
    setError("");
    try {
      const res = await fetch(`/api/faces/register?employeeId=${encodeURIComponent(employeeId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to revoke face profile.");
      }
      setExistingProfile(null);
      toast.success("Biometric face profile revoked");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to revoke face profile.");
    } finally {
      setRevoking(false);
    }
  }

  function resetCapture() {
    stopCamera();
    setSamples([]);
    setRegistered(false);
    setError("");
  }

  const currentStep = CAPTURE_STEPS[Math.min(samples.length, CAPTURE_STEPS.length - 1)];
  const complete = samples.length === CAPTURE_STEPS.length;
  const progress = (samples.length / CAPTURE_STEPS.length) * 100;

  if (registered) {
    return (
      <div className="overflow-hidden rounded-[2rem] border border-emerald-400/20 bg-emerald-950/40 shadow-2xl shadow-black/20">
        <div className="flex min-h-[460px] flex-col items-center justify-center px-6 py-12 text-center">
          <div className="relative mb-6">
            <div className="absolute inset-0 animate-ping rounded-full bg-emerald-400/15" />
            <div className="relative flex size-20 items-center justify-center rounded-full bg-emerald-400 text-emerald-950 shadow-xl shadow-emerald-950/40">
              <Check className="size-10 stroke-[3]" />
            </div>
          </div>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            Enrollment complete · AES-256-GCM Encrypted
          </span>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-white">Face profile registered</h2>
          <p className="mt-3 max-w-md text-sm leading-6 text-emerald-100/70">
            {employeeName || "This employee"} can now use face verification at the attendance kiosk.
          </p>
          <div className="mt-8 flex w-full max-w-sm gap-3">
            <Button
              variant="outline"
              onClick={resetCapture}
              className="h-11 flex-1 border-emerald-400/20 bg-transparent text-emerald-100 hover:bg-emerald-400/10"
            >
              <RefreshCw className="size-4" />
              Re-enroll
            </Button>
            <Button
              onClick={() => window.location.assign("/dashboard/employees")}
              className="h-11 flex-1 bg-emerald-400 text-emerald-950 hover:bg-emerald-300"
            >
              Done
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid overflow-hidden rounded-[2rem] border border-slate-800 bg-slate-900 shadow-2xl shadow-black/20 lg:grid-cols-[1.35fr_0.65fr]">
      <div className="border-b border-slate-800 p-4 sm:p-6 lg:border-b-0 lg:border-r">
        <canvas ref={canvasRef} className="hidden" />
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full scale-x-[-1] object-cover transition-opacity duration-300 ${
              cameraActive ? "opacity-100" : "opacity-0"
            }`}
          />

          {!cameraActive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#1e293b_0%,#020617_72%)] px-6 text-center">
              <div className="relative mb-5">
                <div className="absolute inset-0 animate-ping rounded-full bg-blue-500/20" />
                <div className="relative flex size-20 items-center justify-center rounded-full border border-blue-400/30 bg-blue-500/15 text-blue-300">
                  <Video className="size-8" />
                </div>
              </div>
              <p className="text-lg font-bold text-white">Start face capture</p>
              <p className="mt-2 max-w-xs text-sm leading-6 text-slate-400">
                Self-hosted biometric models verify single-face pose quality across five angles.
              </p>
            </div>
          )}

          {cameraActive && (
            <>
              <div className="pointer-events-none absolute inset-[10%_23%] rounded-[44%] border-2 border-white/70 shadow-[0_0_0_999px_rgba(2,6,23,0.24)]" />
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-slate-950/70 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur">
                <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                Camera live
              </div>
              <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-slate-950/75 p-4 text-center text-white backdrop-blur-md">
                <p className="text-sm font-bold">{complete ? "All angles captured" : currentStep.title}</p>
                <p className="mt-1 text-xs text-slate-300">
                  {complete ? "Review the samples, then register the profile." : currentStep.detail}
                </p>
              </div>
            </>
          )}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="leading-5">{error}</span>
          </div>
        )}

        <div className="mt-5 flex gap-3">
          {!cameraActive ? (
            <Button
              onClick={startCamera}
              className="h-12 w-full rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-950/30 hover:bg-blue-500"
            >
              <Camera className="size-4" />
              Open camera
              <ArrowRight className="ml-auto size-4" />
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={stopCamera}
                disabled={capturing || registering}
                className="h-12 rounded-xl border-slate-700 bg-slate-950/40 px-5 text-slate-300 hover:bg-slate-800"
              >
                <ChevronLeft className="size-4" />
                Close
              </Button>
              <Button
                onClick={complete ? registerFace : captureSample}
                disabled={capturing || registering || !modelsReady}
                className={`h-12 flex-1 rounded-xl text-white shadow-lg ${
                  complete
                    ? "bg-emerald-600 shadow-emerald-950/30 hover:bg-emerald-500"
                    : "bg-blue-600 shadow-blue-950/30 hover:bg-blue-500"
                }`}
              >
                {capturing || registering ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : complete ? (
                  <ShieldCheck className="size-4" />
                ) : (
                  <ScanFace className="size-4" />
                )}
                {registering
                  ? "Encrypting & saving…"
                  : capturing
                    ? "Verifying face…"
                    : complete
                      ? "Register face profile"
                      : `Capture ${samples.length + 1} of ${CAPTURE_STEPS.length}`}
              </Button>
            </>
          )}
        </div>
      </div>

      <aside className="flex flex-col bg-slate-950/35 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
            <ScanFace className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">{employeeName || "Employee"}</p>
            <p className="text-xs text-slate-500">{employeeCode || "Face enrollment"}</p>
          </div>
        </div>

        {existingProfile && (
          <div className="mt-5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-300">
                Active profile v{existingProfile.version}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={revoking}
                onClick={revokeFaceProfile}
                className="h-7 px-2 text-red-400 hover:bg-red-500/15 hover:text-red-300"
              >
                <Trash2 className="size-3.5 mr-1" />
                {revoking ? "Revoking..." : "Revoke"}
              </Button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Model: {existingProfile.modelVersion}
            </p>
          </div>
        )}

        <div className="mt-6">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300">Capture progress</span>
            <span className="font-bold text-blue-400">
              {samples.length}/{CAPTURE_STEPS.length}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-blue-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <div className="mt-6 grid grid-cols-5 gap-2">
          {CAPTURE_STEPS.map((step, index) => {
            const sample = samples[index];
            return (
              <div
                key={step.title}
                className="group relative aspect-square overflow-hidden rounded-xl bg-slate-800"
              >
                {sample ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sample.image}
                      alt={`Face sample ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeSample(index)}
                      className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-white opacity-0 transition group-hover:opacity-100"
                      aria-label={`Remove face sample ${index + 1}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs font-bold text-slate-600">
                    {index + 1}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-7 space-y-3">
          <Tip icon={Sparkles} title="Even lighting" copy="Avoid strong backlight or deep shadows." />
          <Tip icon={Images} title="One person only" copy="Multiple faces are automatically rejected." />
          <Tip icon={CheckCircle2} title="Natural appearance" copy="Remove masks and tinted glasses." />
        </div>

        <div className="mt-auto pt-8">
          <div className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" />
            <p className="text-[11px] leading-5 text-slate-400">
              Descriptors are L2-normalized and encrypted with AES-256-GCM at rest. Raw photos are not persisted.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}

function Tip({
  icon: Icon,
  title,
  copy,
}: {
  icon: typeof Sparkles;
  title: string;
  copy: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-400">
        <Icon className="size-4" />
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-200">{title}</p>
        <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{copy}</p>
      </div>
    </div>
  );
}
