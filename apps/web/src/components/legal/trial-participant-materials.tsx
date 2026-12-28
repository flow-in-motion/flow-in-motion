import { useId } from "react";

import { trialParticipantMaterials } from "@/data/trial-participant-materials";

export function TrialParticipantMaterialsSection() {
  const headingId = useId();
  if (!trialParticipantMaterials) return null;

  const materials = [
    { label: "Participant information", href: trialParticipantMaterials.participantInformationUrl },
    { label: "Consent form", href: trialParticipantMaterials.consentFormUrl },
    { label: "Trial privacy notice", href: trialParticipantMaterials.privacyUrl },
    { label: "Trial terms", href: trialParticipantMaterials.termsUrl },
    { label: "Ethics information", href: trialParticipantMaterials.ethicsInformationUrl },
  ];

  return (
    <section
      aria-labelledby={headingId}
      className="w-full rounded-lg border bg-card px-4 py-3 text-left text-sm"
    >
      <h2 id={headingId} className="font-semibold">
        Trial participant materials
      </h2>
      <ul className="mt-2 grid gap-2">
        {materials.map(({ label, href }) => href && (
          <li key={label}>
            <a className="text-primary underline underline-offset-4" href={href}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
