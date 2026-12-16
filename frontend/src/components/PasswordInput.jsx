import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useI18n } from "../lib/i18n";

/**
 * Drop-in password input with a crisp Eye / EyeOff visibility toggle button.
 * Preserves all native <input> props and works seamlessly in Light & Dark mode.
 */
export default function PasswordInput({
  className = "",
  wrapperClassName = "",
  iconClassName = "",
  ...rest
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  const label = visible ? t("Hide password") : t("Show password");
  const mergedInputClass = `${className} pr-10`.trim();

  return (
    <div className={`relative w-full ${wrapperClassName}`.trim()}>
      <input
        {...rest}
        type={visible ? "text" : "password"}
        className={mergedInputClass}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        title={label}
        aria-pressed={visible}
        className={`absolute inset-y-0 right-0 flex items-center justify-center px-2.5 text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 focus:outline-none transition-colors ${iconClassName}`.trim()}
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}
