import { IndustryProfile, IndustryProfileId } from './types';

export const INDUSTRY_PROFILES: Record<IndustryProfileId, IndustryProfile> = {
  FINANCE_SOX_PCI: {
    id: 'FINANCE_SOX_PCI',
    name: 'Financial Risk & Controls (SOX 404 / PCI-DSS 4.0)',
    shortLabel: 'Finance (SOX / PCI-DSS)',
    regulations: ['SOX Section 404', 'PCI-DSS v4.0 Req. 6 & 12', 'Basel Operational Risk'],
    reviewCycleDays: 90,
    requireDistinctReviewer: true,
    requireDesignatedOwner: true,
    rules: [
      {
        id: 'FIN-01',
        controlRef: 'SOX-404.1 / PCI-12.1',
        title: 'Document Control Metadata & Effective Date',
        severity: 'CRITICAL',
        description:
          'SOP must declare an explicit document control identifier (e.g., SOP-FIN-xxx) and effective or review date.',
        requiredHeadingPatterns: ['document control', 'metadata', 'control header', 'scope'],
        requiredContentPatterns: ['sop-[a-z0-9-]+|policy-[a-z0-9-]+|ctrl-[a-z0-9-]+', '20\\d{2}-\\d{2}-\\d{2}'],
        remediationHint:
          'Add a Document Control section containing a unique SOP ID (e.g., SOP-FIN-042) and ISO effective date (YYYY-MM-DD).',
      },
      {
        id: 'FIN-02',
        controlRef: 'SOX-ITGC-CHG',
        title: 'Risk Impact & Control Boundary Assessment',
        severity: 'CRITICAL',
        description:
          'Financial SOP changes must document operational/financial risk impact and affected internal controls.',
        requiredHeadingPatterns: ['risk assessment', 'risk impact', 'control impact', 'compliance scope'],
        remediationHint:
          'Document affected financial controls, blast radius, and risk severity under a Risk Assessment heading.',
      },
      {
        id: 'FIN-03',
        controlRef: 'PCI-6.5 / SOX-SOD',
        title: 'Segregation of Duties & Dual-Control Approval Matrix',
        severity: 'CRITICAL',
        description:
          'SOP must specify distinct author, operational approver, and independent risk/compliance reviewer roles.',
        requiredHeadingPatterns: ['approval', 'sign-off', 'segregation of duties', 'roles and responsibilities'],
        remediationHint:
          'Include an Approval / Segregation of Duties matrix separating preparer, executor, and independent reviewer.',
      },
      {
        id: 'FIN-04',
        controlRef: 'PCI-12.10 / BASEL-BCP',
        title: 'Rollback, Contingency & Escalation Procedure',
        severity: 'HIGH',
        description:
          'Changes to financial workflows must specify deterministic rollback steps and incident escalation contacts.',
        requiredHeadingPatterns: ['rollback', 'contingency', 'backout', 'escalation'],
        remediationHint:
          'Add a Rollback & Escalation section detailing step-by-step recovery triggers and risk escalation contacts.',
      },
      {
        id: 'FIN-05',
        controlRef: 'SOX-404.3',
        title: 'Revision History & Change Rationale',
        severity: 'MEDIUM',
        description:
          'Every regulated financial procedure requires an auditable revision log explaining why each version changed.',
        requiredHeadingPatterns: ['revision history', 'change log', 'version history', 'audit trail'],
        remediationHint:
          'Maintain a Revision History table recording version numbers, change rationale, and reviewers.',
      },
    ],
  },
  HEALTHCARE_GXP_21CFR11: {
    id: 'HEALTHCARE_GXP_21CFR11',
    name: 'Healthcare & Life Sciences (FDA 21 CFR Part 11 / GxP / HIPAA)',
    shortLabel: 'Healthcare (GxP / 21 CFR 11)',
    regulations: ['FDA 21 CFR Part 11', 'EU GMP Annex 11', 'HIPAA Security Rule'],
    reviewCycleDays: 180,
    requireDistinctReviewer: true,
    requireDesignatedOwner: true,
    rules: [
      {
        id: 'MED-01',
        controlRef: '21CFR11.10(e) / GxP-DOC',
        title: 'Controlled SOP Number, Version & Effective Date',
        severity: 'CRITICAL',
        description:
          'Controlled clinical/GxP SOP must carry an unambiguous SOP ID (e.g., SOP-GXP-xxx) and effective date.',
        requiredHeadingPatterns: ['document control', 'purpose and scope', 'purpose', 'controlled metadata'],
        requiredContentPatterns: ['sop-[a-z0-9-]+|gxp-[a-z0-9-]+|qms-[a-z0-9-]+', '20\\d{2}-\\d{2}-\\d{2}'],
        remediationHint:
          'Add a Document Control block with controlled SOP ID (e.g., SOP-GXP-108) and ISO effective date (YYYY-MM-DD).',
      },
      {
        id: 'MED-02',
        controlRef: 'HIPAA-164.312 / GxP-VAL',
        title: 'Patient Safety, Data Integrity (ALCOA+) & PHI Safeguards',
        severity: 'CRITICAL',
        description:
          'Procedure must address patient safety, electronic record integrity (ALCOA+), or Protected Health Information safeguards.',
        requiredHeadingPatterns: ['data integrity', 'patient safety', 'phi safeguards', 'quality risk', 'alcoa'],
        remediationHint:
          'Include a Data Integrity & Patient Safety section covering ALCOA+ record controls and PHI access boundaries.',
      },
      {
        id: 'MED-03',
        controlRef: '21CFR11.50 / 21CFR11.200',
        title: 'QA Electronic Signature & Dual-Verification Manifestation',
        severity: 'CRITICAL',
        description:
          'Quality Assurance independent review and electronic signature responsibilities must be explicitly defined.',
        requiredHeadingPatterns: ['quality assurance', 'electronic signature', 'approval', 'sign-off'],
        remediationHint:
          'Define QA independent reviewer sign-off obligations and electronic signature meaning (Author vs QA Approval).',
      },
      {
        id: 'MED-04',
        controlRef: 'ICH-Q10 / CAPA',
        title: 'Deviation Handling, CAPA & Training Impact',
        severity: 'HIGH',
        description:
          'SOP changes must specify deviation escalation, CAPA triggers, and staff retraining requirements prior to rollout.',
        requiredHeadingPatterns: ['deviation', 'capa', 'training', 'corrective action'],
        remediationHint:
          'Add a Deviation, CAPA & Retraining section specifying mandatory staff qualification updates.',
      },
      {
        id: 'MED-05',
        controlRef: 'GMP-4.8',
        title: 'Revision History & Periodic Review Schedule',
        severity: 'MEDIUM',
        description:
          'Controlled GxP documentation must maintain full version change rationale and periodic review cadence.',
        requiredHeadingPatterns: ['revision history', 'change history', 'version history', 'review schedule'],
        remediationHint:
          'Maintain a Revision History section logging version changes, rationale, and next periodic review date.',
      },
    ],
  },
};

export function getIndustryProfile(profileId?: string): IndustryProfile {
  if (profileId && profileId in INDUSTRY_PROFILES) {
    return INDUSTRY_PROFILES[profileId as IndustryProfileId];
  }
  return INDUSTRY_PROFILES.FINANCE_SOX_PCI;
}

export function listIndustryProfiles(): IndustryProfile[] {
  return Object.values(INDUSTRY_PROFILES);
}
