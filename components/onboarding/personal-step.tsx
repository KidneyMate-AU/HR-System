"use client";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { COUNTRY_OPTIONS, type OnboardingValues } from "@/lib/onboarding/schema";

type Props = {
  values: OnboardingValues;
  errors: Partial<Record<keyof OnboardingValues, string>>;
  onChange: (name: keyof OnboardingValues, value: string) => void;
  onNext: () => void;
};

const FIELDS: {
  name: keyof OnboardingValues;
  label: string;
  required?: boolean;
  type?: string;
  autoComplete?: string;
  description?: string;
}[] = [
  { name: "preferredName", label: "Preferred name", autoComplete: "nickname" },
  { name: "phone", label: "Phone", required: true, type: "tel", autoComplete: "tel", description: "Include your country code, such as +61." },
  { name: "dateOfBirth", label: "Date of birth", required: true, type: "date", autoComplete: "bday" },
  { name: "addressLine1", label: "Address line 1", required: true, autoComplete: "address-line1" },
  { name: "addressLine2", label: "Address line 2", autoComplete: "address-line2" },
  { name: "city", label: "City or suburb", required: true, autoComplete: "address-level2" },
  { name: "stateRegion", label: "State or region", autoComplete: "address-level1" },
  { name: "postcode", label: "Postcode", autoComplete: "postal-code" },
];

const URL_FIELDS: { name: keyof OnboardingValues; label: string }[] = [
  { name: "linkedinUrl", label: "LinkedIn" },
  { name: "portfolioUrl", label: "Portfolio" },
];

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function PersonalStep({ values, errors, onChange, onNext }: Props) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onNext();
      }}
    >
      <FieldGroup>
        {FIELDS.map(({ name, label, required, type, autoComplete, description }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`onb-${name}`}>
              {label}
              {required ? <span aria-hidden> *</span> : <span className="font-normal text-muted-foreground"> (optional)</span>}
            </FieldLabel>
            <Input
              id={`onb-${name}`}
              type={type}
              autoComplete={autoComplete}
              required={required}
              value={values[name]}
              aria-invalid={!!errors[name]}
              onChange={(e) => onChange(name, e.target.value)}
            />
            {description ? <FieldDescription>{description}</FieldDescription> : null}
            <FieldError errors={errors[name] ? [{ message: errors[name] }] : undefined} />
          </Field>
        ))}
        <Field data-invalid={!!errors.country}>
          <FieldLabel htmlFor="onb-country">
            Country<span aria-hidden> *</span>
          </FieldLabel>
          <select
            id="onb-country"
            className={selectClass}
            autoComplete="country"
            required
            value={values.country}
            aria-invalid={!!errors.country}
            onChange={(e) => onChange("country", e.target.value)}
          >
            <option value="">Choose a country</option>
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <FieldError errors={errors.country ? [{ message: errors.country }] : undefined} />
        </Field>
        {URL_FIELDS.map(({ name, label }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`onb-${name}`}>
              {label}
              <span className="font-normal text-muted-foreground"> (optional)</span>
            </FieldLabel>
            <Input
              id={`onb-${name}`}
              type="url"
              value={values[name]}
              aria-invalid={!!errors[name]}
              onChange={(e) => onChange(name, e.target.value)}
            />
            <FieldError errors={errors[name] ? [{ message: errors[name] }] : undefined} />
          </Field>
        ))}
        <div>
          <Button type="submit">Continue</Button>
        </div>
      </FieldGroup>
    </form>
  );
}
