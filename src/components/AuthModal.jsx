import { useEffect, useId, useRef, useState } from "react";
import { hasViewAccess, signInWithEmail, signOutUser } from "../services/firebase";

const ROLE_LABELS = {
  historian: "Historian",
  museum: "Museum Admin"
};

function formatAuthError(err) {
  switch (err?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many sign-in attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error while contacting Firebase Authentication.";
    default:
      return err?.message || "Unable to sign in. Please try again.";
  }
}

export default function AuthModal({
  open,
  targetView,
  currentUser,
  currentRole,
  theme,
  onSuccess,
  onClose
}) {
  const dialogRef = useRef(null);
  const emailId = useId();
  const passwordId = useId();
  const titleId = useId();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setErrorMsg("");
      setPassword("");
      setShowPassword(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    // Light-dismiss fallback for browsers without native closedby="any" (e.g. Safari)
    let cleanupFallback = null;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (event) => {
        const rect = dialog.getBoundingClientRect();
        return (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        );
      };
      const onPointerDown = (event) => {
        pressedOutside = isOutside(event);
      };
      const onPointerUp = (event) => {
        if (pressedOutside && isOutside(event)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  const roleLabel = ROLE_LABELS[targetView] || "Authorized Staff";

  async function handleSubmit(e) {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMsg("");
    setIsSubmitting(true);
    try {
      const { user, role } = await signInWithEmail(email.trim(), password);
      if (!hasViewAccess(role, targetView)) {
        setErrorMsg(
          `Signed in as ${user.email}, but this account does not have ${roleLabel} access.`
        );
        return;
      }
      setPassword("");
      onSuccess(targetView);
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOutCurrent() {
    setErrorMsg("");
    try {
      await signOutUser();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    }
  }

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      className="m-auto w-[min(92vw,440px)] rounded-2xl border p-0 shadow-2xl"
      style={{
        backgroundColor: theme.surface,
        borderColor: theme.border,
        color: theme.text
      }}
    >
      <div className="p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 id={titleId} className="text-2xl font-heading font-bold" style={{ color: theme.accent }}>
              {roleLabel} Sign In
            </h1>
            <p className="text-xs mt-1" style={{ color: theme.subtext }}>
              Authenticate with an authorized Firebase account to access {roleLabel} mode.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close sign-in dialog"
            className="min-h-[36px] min-w-[36px] rounded-lg border text-sm font-bold flex items-center justify-center hover:opacity-80"
            style={{ borderColor: theme.border, color: theme.subtext }}
          >
            ✕
          </button>
        </div>

        {currentUser && !hasViewAccess(currentRole, targetView) && (
          <div
            className="mb-5 p-3.5 rounded-xl border text-xs leading-relaxed"
            style={{ borderColor: theme.border, backgroundColor: theme.headerBg, color: theme.text }}
          >
            <p className="mb-2">
              Currently signed in as <strong>{currentUser.email}</strong>
              {currentRole ? ` (${currentRole})` : " (no staff role assigned)"}.
            </p>
            <button
              type="button"
              onClick={handleSignOutCurrent}
              className="underline font-semibold"
              style={{ color: theme.accent }}
            >
              Sign out to switch accounts
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-500/60 bg-red-900/25 px-4 py-3 text-sm text-red-200"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor={emailId} className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: theme.subtext }}>
              Email Address <span aria-hidden="true">*</span>
            </label>
            <input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full min-h-[48px] rounded-xl border px-4 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                backgroundColor: theme.bg,
                borderColor: theme.border,
                color: theme.text
              }}
            />
          </div>

          <div>
            <label htmlFor={passwordId} className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: theme.subtext }}>
              Password <span aria-hidden="true">*</span>
            </label>
            <div className="relative flex items-center">
              <input
                id={passwordId}
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border pl-4 pr-16 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{
                  backgroundColor: theme.bg,
                  borderColor: theme.border,
                  color: theme.text
                }}
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 px-2.5 py-1.5 text-xs font-semibold rounded-lg"
                style={{ color: theme.accent }}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold uppercase tracking-wider"
              style={{ borderColor: theme.border, color: theme.subtext }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest disabled:opacity-50"
              style={{ backgroundColor: theme.accentGlow, color: theme.buttonText }}
            >
              {isSubmitting ? "Signing In..." : "Sign In"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
