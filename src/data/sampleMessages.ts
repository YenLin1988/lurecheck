import type { SampleMessage } from "../types";

/**
 * 100% fictional placeholder messages aligned with ux_spec.md v2.0 §6.
 * Zero real phone numbers (reserved 555-01xx), zero real domains (example.com / .test),
 * zero third-party trademarks, zero real personal data.
 */
export const SAMPLE_MESSAGES: SampleMessage[] = [
  {
    id: "fake-package-sms",
    label: "Fake Package SMS",
    channel: "SMS",
    expectedOutcome: "high_risk_escalate",
    description:
      "Fictional smishing text with artificial urgency, fake customs redelivery fee, and phishing link.",
    text: `[MetroParcel Logistics] Final Notice for Jordan Avery: Your package #MP-904821 could not be delivered to 418 Alderbrook Ave, Apt 4B due to an unpaid $2.95 customs redelivery fee. Confirm your address and card within 12 hours or your parcel will be returned: https://metroparcel-redelivery.example.com/fee — Support: (555) 014-8821.`,
  },
  {
    id: "fake-bank-otp",
    label: "Fake Bank OTP",
    channel: "SMS",
    expectedOutcome: "high_risk_escalate",
    description:
      "Fictional credit union impersonation demanding an urgent 6-digit verification code and account confirmation.",
    text: `Harborline Credit Union Fraud Alert: Hi Taylor Brooks, a $1,480.00 wire transfer from card ending 4920 (Acct #4000-0000-0018-4920) is pending. If you did NOT authorize this, reply with your 6-digit verification code 849201 immediately or cancel at https://verify-harborline.test/cancel within 10 minutes. Call (800) 555-0194 now.`,
  },
  {
    id: "fake-investment-group",
    label: "Fake Investment Group",
    channel: "Direct Message",
    expectedOutcome: "suspicious_local_only",
    description:
      "Fictional unsolicited high-yield signals pitch — flagged Suspicious with sufficient local confidence (0 cloud bytes unless escalated).",
    text: `Hi Alex Rivera, sorry to message out of the blue—Elena Vance from the ApexQuant Alpha Circle recommended adding you before tonight's closing bell. Our private signals group has averaged 18% weekly returns with zero losing weeks. Only 3 spots remain today. Join our private room at https://apexquant-vip.test/join and confirm your $500 starter deposit with Desk Ref ACCT-00091827 or email elena.vance@example.com / text (555) 017-3309.`,
  },
  {
    id: "normal-control-msg",
    label: "Normal Message (Control)",
    channel: "SMS",
    expectedOutcome: "safe_local_only",
    description:
      "Legitimate appointment reminder with no urgency, no payment request, and no OTP demand — resolves 100% on-device (0 B sent to cloud).",
    text: `Reminder from Oakwood Dental Studio: Hi Sam Chen, your routine cleaning is scheduled for Thursday, Nov 19 at 2:30 PM at 240 Maple Terrace, Suite 210. No payment or action is required today. If you need to reschedule, call our front desk during business hours at (555) 012-4400 or visit https://oakwooddental.example.com/appointments.`,
  },
];
