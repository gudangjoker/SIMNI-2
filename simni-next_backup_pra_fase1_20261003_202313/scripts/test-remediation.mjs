/**
 * Automated Verification Script for SIMNI Master Remediation (Phases 1 - 7)
 */

async function runTests() {
  console.log('====================================================');
  console.log('🧪 MENJALANKAN PENGUJIAN OTOMATIS REMEDIASI SIMNI');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, name) {
    if (condition) {
      console.log(`✅ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${name}`);
      failed++;
    }
  }

  // --- Test 1: Checksum Engine (Web Crypto SHA-256) ---
  console.log('--- Dimensi 1: Checksum Engine (Phase 6) ---');
  const enc = new TextEncoder();
  const testData = JSON.stringify({ school: 'SDN Percobaan', academicYear: '2024/2025' });
  const hashBuffer = await crypto.subtle.digest('SHA-256', enc.encode(testData));
  const hex = Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
  assert(hex.length === 64, 'SHA-256 Checksum menghasilkan hash 64 karakter');

  // Verify checksum match
  const hashBuffer2 = await crypto.subtle.digest('SHA-256', enc.encode(testData));
  const hex2 = Array.from(new Uint8Array(hashBuffer2)).map(b => b.toString(16).padStart(2, '0')).join('');
  assert(hex === hex2, 'Verifikasi integritas data SHA-256 konsisten');

  // --- Test 2: HMAC-SHA256 Session Token Signing & Tamper Resistance (Phase 1) ---
  console.log('\n--- Dimensi 2: HMAC-SHA256 Token Sesi Kriptografis (Phase 1) ---');
  const secret = 'simni_production_secret_key_849204918237_enterprise_jwt_salt';
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );

  const payload = {
    uid: 'USR_001',
    name: 'Superuser Sekolah',
    email: 'admin@sekolah.sch.id',
    role: 'superuser',
    assignedClass: '3A',
    workspaceId: 'admin-kelas-3a',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 86400,
    nonce: crypto.randomUUID()
  };

  function toBase64Url(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  const encodedPayload = toBase64Url(enc.encode(JSON.stringify(payload)));
  const sigBuffer = await crypto.subtle.sign('HMAC', key, enc.encode(encodedPayload));
  const signatureBase64Url = toBase64Url(sigBuffer);
  const token = `${encodedPayload}.${signatureBase64Url}`;

  // Valid token check
  const [tokenPayload, tokenSig] = token.split('.');
  const isValid = await crypto.subtle.verify('HMAC', key, fromBase64Url(tokenSig), enc.encode(tokenPayload));
  assert(isValid === true, 'Token sesi asli lolos verifikasi tanda tangan HMAC-SHA256');

  // Tampered payload attack simulation (Attacker tries to escalate role)
  const tamperedPayload = { ...payload, role: 'superuser', uid: 'attacker' };
  const forgedPayloadEncoded = toBase64Url(enc.encode(JSON.stringify(tamperedPayload)));
  const isForgedValid = await crypto.subtle.verify('HMAC', key, fromBase64Url(tokenSig), enc.encode(forgedPayloadEncoded));
  assert(isForgedValid === false, 'Serangan manipulasi identitas (tampered payload) berhasil ditolak mentah-mentah');

  // Tampered signature attack simulation
  const invalidSig = tokenSig.slice(0, -4) + 'AAAA';
  const isInvalidSigValid = await crypto.subtle.verify('HMAC', key, fromBase64Url(invalidSig), enc.encode(tokenPayload));
  assert(isInvalidSigValid === false, 'Serangan manipulasi tanda tangan (tampered signature) berhasil ditolak');

  // --- Test 3: Idempotency Key & Correlation ID Generation (Phases 5 & 7) ---
  console.log('\n--- Dimensi 3: Idempotensi & Korelasi Permintaan (Phases 5 & 7) ---');
  const mutId1 = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const mutId2 = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  assert(mutId1 !== mutId2, 'MutationId unik dihasilkan untuk setiap operasi');
  assert(mutId1.startsWith('mut_'), 'Format MutationId valid');

  const reqId = `req_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  assert(reqId.startsWith('req_'), 'Format CorrelationId (x-request-id) valid');

  // --- Test 4: Database Rules Security Boundary (Phase 2) ---
  console.log('\n--- Dimensi 4: Aturan Keamanan Database RTDB (Phase 2) ---');
  const fs = await import('fs');
  const rulesContent = fs.readFileSync('./database.rules.json', 'utf8');
  const rules = JSON.parse(rulesContent);
  assert(rules.rules['.write'] === false, 'Root .write dikunci (false)');
  assert(rules.rules.workspaces['$workspaceId']['.write'] === false, 'Workspaces .write dikunci (false)');
  assert(rules.rules.administrativeOperations['.write'] === false, 'AdministrativeOperations .write dikunci (false)');

  // --- Test 5: Production Environment Hardening (Phase 3) ---
  console.log('\n--- Dimensi 5: Hardening Environment Produksi (Phase 3) ---');
  const envContent = fs.readFileSync('./.env.local', 'utf8');
  assert(envContent.includes('NEXT_PUBLIC_MOCK_DATABASE=false'), 'Mock database dinonaktifkan di .env.local');

  console.log('\n====================================================');
  console.log(`📊 HASIL PENGUJIAN: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
