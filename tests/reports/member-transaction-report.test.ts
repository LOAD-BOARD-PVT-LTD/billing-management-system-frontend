import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberTransactionProfile,
  buildMemberTransactionProfileEntries,
  isReportableMemberTransactionReceipt,
  resolveMemberTransactionOwners,
  searchMemberTransactionCandidates,
  summarizeMemberTransactionRows,
  type MemberTransactionCandidate,
} from '@/features/reports/utils/member-transaction-report';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { toEnglishDigits } from '@/utils/numbers';

const candidates: MemberTransactionCandidate[] = [
  {
    id: 'vehicle-1',
    vehicleNumber: 'MA PRA-04-001-KHA-0263',
    memberNumber: 'ORG-BRANCH-0010',
    ownerName: 'Uttam Truck Dhuwani Sewa',
    phone: '9844111023',
    address: 'Bardibash',
    vehicleType: 'Truck',
    branchName: 'Hetauda',
    transactions: [],
  },
  {
    id: 'vehicle-2',
    vehicleNumber: 'NA-6-KHA-4808',
    memberNumber: 'ORG-BRANCH-0011',
    ownerName: 'Transport Association Nepal',
    phone: '9851101394',
    address: '',
    vehicleType: 'Truck',
    branchName: 'Hetauda',
    transactions: [],
  },
];

test('member transaction reports exclude cancelled receipts but retain non-voided membership receipts', () => {
  assert.equal(isReportableMemberTransactionReceipt({ billingType: 'MEMBERSHIP', status: 'PAID' }), true);
  assert.equal(isReportableMemberTransactionReceipt({ billingType: 'MEMBERSHIP', status: 'PENDING' }), true);
  assert.equal(isReportableMemberTransactionReceipt({ billingType: 'MEMBERSHIP', status: 'CANCELLED' }), false);
  assert.equal(isReportableMemberTransactionReceipt({ billingType: 'GENERAL', status: 'PAID' }), false);
});

test('member transaction search matches vehicle, owner, phone, and member number', () => {
  assert.deepEqual(searchMemberTransactionCandidates(candidates, 'ma pra 04'), [candidates[0]]);
  assert.deepEqual(searchMemberTransactionCandidates(candidates, 'uttam truck'), [candidates[0]]);
  assert.deepEqual(searchMemberTransactionCandidates(candidates, '9844111023'), [candidates[0]]);
  assert.deepEqual(searchMemberTransactionCandidates(candidates, 'ORG-BRANCH-0011'), [candidates[1]]);
});

test('member transaction search returns no candidates for blank or unmatched queries', () => {
  assert.deepEqual(searchMemberTransactionCandidates(candidates, '  '), []);
  assert.deepEqual(searchMemberTransactionCandidates(candidates, 'not found'), []);
});

test('report vehicle and phone digits normalize to English digits', () => {
  assert.equal(toEnglishDigits('State-३-D-HN-५६६५'), 'State-3-D-HN-5665');
  assert.equal(toEnglishDigits('९८४४१११०२३'), '9844111023');
});

test('member transaction search preserves Devanagari matras when matching owner names', () => {
  const nepaliCandidate: MemberTransactionCandidate = {
    id: 'vehicle-np',
    vehicleNumber: 'BA-1-KHA-2222',
    memberNumber: 'ORG-0099',
    ownerName: 'सुजिता कुमारी श्रेष्ठ',
    phone: '9800000001',
    address: 'हेटौंडा',
    vehicleType: 'Truck',
    branchName: 'Main Branch',
    transactions: [],
  };

  assert.deepEqual(searchMemberTransactionCandidates([nepaliCandidate], 'सुजिता'), [nepaliCandidate]);
  assert.deepEqual(searchMemberTransactionCandidates([nepaliCandidate], 'श्रेष्ठ'), [nepaliCandidate]);
});

test('buildMemberTransactionProfile returns the exact 11 screenshot headings for single vs two owners', () => {
  const baseInput = {
    vehicleNumber: 'DH-02-JHA-0200',
    phone: '9860000000',
    insuranceNumber: '',
    address: 'Madhesh Province (P2), Mahottari, local, 09',
    insuranceDate: '',
    printDate: '२०८३-०८-१२',
    vehicleType: '22 dimensional',
    checkpassDate: '',
    bluebookDate: '',
    insuranceCompany: '',
  };

  // Single owner: shows only धनीको नाम (no संचालक)
  const singleEntries = buildMemberTransactionProfileEntries({
    ...baseInput,
    ownerName: 'Bomjan Jamuna',
    operatorName: '',
  });
  assert.deepEqual(
    singleEntries.map((entry) => entry.key),
    [
      'vehicleNumber',
      'owner',
      'phone',
      'insuranceNumber',
      'address',
      'insuranceDate',
      'printDate',
      'vehicleType',
      'checkpassDate',
      'bluebookDate',
      'insuranceCompany',
    ],
  );
  assert.deepEqual(singleEntries[1].lines, [{ label: 'धनीको नाम', value: 'Bomjan Jamuna' }]);
  assert.deepEqual(
    buildMemberTransactionProfile({ ...baseInput, ownerName: 'Bomjan Jamuna' }).map(([label]) => label),
    [
      'सवारी नं.',
      'धनीको नाम',
      'सम्पर्क नं.',
      'बीमा नं.',
      'ठेगाना',
      'बीमा मिति',
      'प्रिन्ट मिति',
      'सवारी प्रकार',
      'चेकपास मिति',
      'ब्लुबुक मिति',
      'बीमा कम्पनी',
    ],
  );

  // Two distinct owners: shows संचालक first and धनीको नाम second inside the owner cell
  const twoOwnerEntries = buildMemberTransactionProfileEntries({
    ...baseInput,
    ownerName: 'Bomjan Jamuna',
    operatorName: 'GANGA JAMUNA',
  });
  assert.deepEqual(twoOwnerEntries[1].lines, [
    { label: 'संचालक', value: 'GANGA JAMUNA' },
    { label: 'धनीको नाम', value: 'Bomjan Jamuna' },
  ]);
  const twoOwnerPairs = buildMemberTransactionProfile({
    ...baseInput,
    ownerName: 'Bomjan Jamuna',
    operatorName: 'GANGA JAMUNA',
  });
  assert.equal(twoOwnerPairs[1][0], '');
  assert.equal(twoOwnerPairs[1][1], 'संचालक: GANGA JAMUNA\nधनीको नाम: Bomjan Jamuna');

  for (const unwanted of ['सदस्य नं.', 'सवारी वर्ग', 'जारी मिति', 'सुरु मिति', 'सदस्यता मिति', 'कारोबार संख्या']) {
    assert.equal(
      singleEntries.some((entry) => entry.lines.some((line) => line.label === unwanted)),
      false,
      `Unexpected heading: ${unwanted}`,
    );
  }
});

test('member transaction owner resolution and profile handle all edge cases cleanly without throwing', () => {
  // 1. Duplicate owner & operator (whitespace/casing variants) -> single owner धनीको नाम
  const dupEntries = buildMemberTransactionProfileEntries({
    ownerName: '  Bomjan   Jamuna ',
    operatorName: 'BOMJAN   JAMUNA',
  });
  assert.equal(dupEntries[1].lines.length, 1);
  assert.deepEqual(dupEntries[1].lines, [{ label: 'धनीको नाम', value: 'Bomjan   Jamuna' }]);

  const caseDup = resolveMemberTransactionOwners({
    receiptOwnerName: 'Ram Bahadur',
    receiptOperatorName: 'ram bahadur',
  });
  assert.equal(caseDup.hasMultipleOwners, false);
  assert.equal(caseDup.dhaniName, 'Ram Bahadur');
  assert.equal(caseDup.sanchalakName, '');

  // 2. Placeholder owner names with a valid operator -> collapse to single owner धनीको नाम
  for (const placeholder of ['', '   ', '-', '—', 'मालिकको विवरण उपलब्ध छैन', null, undefined]) {
    const resolved = resolveMemberTransactionOwners({
      receiptOwnerName: placeholder,
      receiptOperatorName: 'Only Operator',
      tqmsOwners: null,
    });
    assert.equal(resolved.hasMultipleOwners, false);
    assert.equal(resolved.dhaniName, 'Only Operator');
    assert.equal(resolved.sanchalakName, '');
  }

  // 3. Both owner and operator empty/placeholder -> safe '—'
  const emptyEntries = buildMemberTransactionProfileEntries({
    vehicleNumber: null,
    ownerName: '—',
    operatorName: '-',
    phone: '',
    address: 'मालिकको विवरण उपलब्ध छैन',
  });
  assert.deepEqual(emptyEntries[0].lines, [{ label: 'सवारी नं.', value: '—' }]);
  assert.deepEqual(emptyEntries[1].lines, [{ label: 'धनीको नाम', value: '—' }]);
  assert.deepEqual(emptyEntries[4].lines, [{ label: 'ठेगाना', value: '—' }]);

  // 4. TQMS owners: 1 owner -> single dhani; 2 owners -> sanchalak (0) & dhani (1); malformed -> safe fallback
  const oneTqmsOwner = resolveMemberTransactionOwners({
    tqmsOwners: [{ Name: 'Single Owner' }],
  });
  assert.equal(oneTqmsOwner.hasMultipleOwners, false);
  assert.equal(oneTqmsOwner.dhaniName, 'Single Owner');

  const twoTqmsOwners = resolveMemberTransactionOwners({
    tqmsOwners: [{ Name: 'GANGA JAMUNA' }, { Name: 'Bomjan Jamuna' }],
  });
  assert.equal(twoTqmsOwners.hasMultipleOwners, true);
  assert.equal(twoTqmsOwners.sanchalakName, 'GANGA JAMUNA');
  assert.equal(twoTqmsOwners.dhaniName, 'Bomjan Jamuna');

  // 5. 3+ owners with confirmed receipt owner takes precedence over raw TQMS array
  const threeOwnerReceiptWins = resolveMemberTransactionOwners({
    receiptOwnerName: 'Confirmed Third Owner',
    receiptOperatorName: 'Primary Sanchalak',
    tqmsOwners: [
      { Name: 'Primary Sanchalak' },
      { Name: 'Default Second Owner' },
      { Name: 'Confirmed Third Owner' },
    ],
  });
  assert.equal(threeOwnerReceiptWins.hasMultipleOwners, true);
  assert.equal(threeOwnerReceiptWins.sanchalakName, 'Primary Sanchalak');
  assert.equal(threeOwnerReceiptWins.dhaniName, 'Confirmed Third Owner');

  // 6. Malformed/non-array tqmsOwners never throws
  const malformedTqms = resolveMemberTransactionOwners({
    tqmsOwners: 'invalid-string',
    candidateOwnerName: 'Fallback Owner',
  });
  assert.equal(malformedTqms.hasMultipleOwners, false);
  assert.equal(malformedTqms.dhaniName, 'Fallback Owner');
});

test('summarizeMemberTransactionRows computes totals and MemberTransactionReportPage renders them inside TableFooter', () => {
  assert.deepEqual(summarizeMemberTransactionRows([]), { amount: 0, extra: 0 });
  assert.deepEqual(
    summarizeMemberTransactionRows([
      { receipt: { totalAmount: 1131 } as never },
      { receipt: { totalAmount: 3390 } as never },
      { receipt: { totalAmount: 6780 } as never },
    ]),
    { amount: 11301, extra: 0 },
  );

  const pageSource = readWorkspaceFile('features', 'reports', 'components', 'MemberTransactionReportPage.tsx');
  assert.ok(pageSource.includes('<TableFooter>'));
  assert.ok(pageSource.includes("'यस पृष्ठको जम्मा'"));
  assert.ok(pageSource.includes("'छानिएका सबै रेकर्डको जम्मा'"));
  assert.ok(pageSource.includes('footer={tableFooter}'));
  assert.equal(pageSource.includes('भुक्तानी भएको जम्मा रु.'), false);
  assert.equal(pageSource.includes('जम्मा मध्ये अतिरिक्त रु.'), false);
});
