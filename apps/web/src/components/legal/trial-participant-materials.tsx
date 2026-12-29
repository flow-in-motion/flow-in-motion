import { useId } from "react";
import { ExternalLink } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { trialParticipantMaterials } from "@/data/trial-participant-materials";

const title = "Trial participant materials";
const participationNote =
  "Taking part in research is optional. Creating an account does not mean you agree to take part.";
const focusRing = "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Reading links only: nothing here asks for or records research consent.
 * `compact` is a closed disclosure for the registration screen.
 */
export function TrialParticipantMaterialsSection({ compact = false }: { compact?: boolean }) {
  const headingId = useId();
  if (!trialParticipantMaterials) return null;

  const materials = [
    { label: "Participant information", href: trialParticipantMaterials.participantInformationUrl },
    { label: "Consent form", href: trialParticipantMaterials.consentFormUrl },
    { label: "Trial privacy notice", href: trialParticipantMaterials.privacyUrl },
    { label: "Trial terms", href: trialParticipantMaterials.termsUrl },
    { label: "Ethics information", href: trialParticipantMaterials.ethicsInformationUrl },
  ];

  // A new tab keeps anything already typed into the page.
  const links = (
    <ul className={compact ? "mt-2 grid justify-items-center" : "grid justify-items-start"}>
      {materials.map(({ label, href }) => href && (
        <li key={label}>
          <a
            className={`inline-flex items-center gap-1.5 py-1 text-primary underline underline-offset-4 ${focusRing}`}
            href={href}
            target="_blank"
            rel="noreferrer"
          >
            {label}
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );

  if (compact) {
    return (
      <details className="w-full text-sm">
        <summary className={`cursor-pointer py-1 text-muted-foreground hover:text-foreground ${focusRing}`}>
          {title}
        </summary>
        <p className="mt-2 text-muted-foreground">{participationNote}</p>
        {links}
      </details>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <Card>
        <CardHeader>
          <CardTitle id={headingId}>{title}</CardTitle>
          <CardDescription>{participationNote}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">{links}</CardContent>
      </Card>
    </section>
  );
}
