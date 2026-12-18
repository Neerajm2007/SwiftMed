import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/**
 * Reusable password input with an accessible show/hide visibility toggle button.
 */
export default function PasswordInput({
  className = "px-4 py-3 rounded-md border border-outline-variant font-body text-body-md focus:border-primary focus:outline-none",
  ...props
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative flex items-center w-full">
      <input
        {...props}
        type={showPassword ? "text" : "password"}
        className={`w-full pr-11 ${className}`}
      />
      <button
        type="button"
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? "Hide password" : "Show password"}
        aria-pressed={showPassword}
        className="absolute right-3 z-10 p-1 text-on-surface-variant hover:text-primary focus:outline-none cursor-pointer"
      >
        {showPassword ? (
          <EyeOff className="w-5 h-5" aria-hidden="true" />
        ) : (
          <Eye className="w-5 h-5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
