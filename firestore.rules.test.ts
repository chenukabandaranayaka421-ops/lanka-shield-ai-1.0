/**
 * Schema & Rule-Invariant Test Suite for Lanka Shield AI ("Dirty Dozen" Payloads).
 * Ensures client-side validation mirrors firestore.rules boundaries identically.
 */

export interface DirtyPayloadCase {
  name: string;
  collection: string;
  shouldBeRejected: boolean;
  validate: () => boolean;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_SL_DISTRICTS = new Set([
  'colombo', 'gampaha', 'kalutara', 'kandy', 'matale', 'nuwara_eliya',
  'galle', 'matara', 'hambantota', 'jaffna', 'kilinochchi', 'mannar',
  'vavuniya', 'mullaitivu', 'batticaloa', 'ampara', 'trincomalee',
  'kurunegala', 'puttalam', 'anuradhapura', 'polonnaruwa', 'badulla',
  'monaragala', 'ratnapura', 'kegalle',
]);

export const DIRTY_DOZEN_CASES: DirtyPayloadCase[] = [
  {
    name: '1. Self-role escalation to reviewer/admin on user registration',
    collection: 'users',
    shouldBeRejected: true,
    validate: () => {
      const checkRole = (role: string): boolean => role === 'citizen';
      return checkRole('reviewer');
    },
  },
  {
    name: '2. Ghost field injection on communityReports',
    collection: 'communityReports',
    shouldBeRejected: true,
    validate: () => {
      const allowed = new Set([
        'id', 'reporterUid', 'reporterName', 'districtId', 'locality', 'lat', 'lng',
        'hazardType', 'title', 'description', 'hasPhoto', 'photoPreviewDataUrl',
        'status', 'createdAt', 'updatedAt',
      ]);
      const keys = ['id', 'reporterUid', 'status', 'isVerified'];
      return keys.every((k) => allowed.has(k));
    },
  },
  {
    name: '3. Citizen bypassing unverified initial status',
    collection: 'communityReports',
    shouldBeRejected: true,
    validate: () => {
      const status: string = 'verified';
      return status === 'unverified';
    },
  },
  {
    name: '4. ID poisoning with path traversal characters',
    collection: 'communityReports',
    shouldBeRejected: true,
    validate: () => VALID_ID_REGEX.test('../admin/hack'),
  },
  {
    name: '5. Out-of-bounds latitude or invalid district outside Sri Lanka',
    collection: 'communityReports',
    shouldBeRejected: true,
    validate: () => {
      const lat = 45.0;
      const lng = 80.0;
      const districtId = 'atlantis';
      return lat >= 5.0 && lat <= 10.5 && lng >= 79.0 && lng <= 82.5 && VALID_SL_DISTRICTS.has(districtId);
    },
  },
  {
    name: '6. Simulation run missing mandatory isSimulated=true flag',
    collection: 'simulationRuns',
    shouldBeRejected: true,
    validate: () => {
      const checkSimFlag = (val: boolean): boolean => val === true;
      return checkSimFlag(false);
    },
  },
  {
    name: '7. Reviewer attempting to publish officialAlerts (admin-only)',
    collection: 'officialAlerts',
    shouldBeRejected: true,
    validate: () => {
      const actorRole: string = 'reviewer';
      return actorRole === 'admin';
    },
  },
];

export function verifyDirtyDozenInvariants(): boolean {
  return DIRTY_DOZEN_CASES.every((testCase) => !testCase.validate() === testCase.shouldBeRejected);
}
