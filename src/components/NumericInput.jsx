import { useRef, useState } from "react";

const integerFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const decimalFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 20 });

function normalizeValue(value, allowDecimal) {
  let normalized = String(value ?? "").replace(/,/g, ".").replace(/[^\d.]/g, "");
  if (!allowDecimal) return normalized.replace(/\D/g, "");

  const decimalIndex = normalized.indexOf(".");
  if (decimalIndex !== -1) {
    normalized = `${normalized.slice(0, decimalIndex + 1)}${normalized.slice(decimalIndex + 1).replace(/\./g, "")}`;
  }
  return normalized;
}

function formatValue(value, allowDecimal) {
  if (value === "" || value === ".") return value;
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return (allowDecimal ? decimalFormatter : integerFormatter).format(number);
}

export default function NumericInput({
  value,
  onChange,
  allowDecimal = false,
  selectZeroOnFocus = true,
  ...props
}) {
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);
  const rawValue = String(value ?? "");

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode={allowDecimal ? "decimal" : "numeric"}
      value={focused && allowDecimal ? rawValue : formatValue(rawValue, allowDecimal)}
      onFocus={(event) => {
        setFocused(true);
        if (selectZeroOnFocus && Number(rawValue) === 0) {
          requestAnimationFrame(() => inputRef.current?.select());
        }
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        props.onBlur?.(event);
      }}
      onChange={(event) => onChange?.({ target: { value: normalizeValue(event.target.value, allowDecimal) } })}
    />
  );
}
