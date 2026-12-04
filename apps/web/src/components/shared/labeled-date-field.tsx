import { DatePickerInput } from "@/components/ui/date-picker-input";
export function LabeledDateField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <DatePickerInput
        id={id}
        label={label}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
