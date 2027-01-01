export interface TrialParticipantMaterials {
  participantInformationUrl: string;
  consentFormUrl: string;
  privacyUrl: string;
  termsUrl: string;
  ethicsInformationUrl?: string;
}

// Enable together after Phase 4 ethics approval and Research Data Steward sign-off.
export const trialParticipantMaterials: TrialParticipantMaterials | null = null;
