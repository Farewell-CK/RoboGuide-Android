import './setup-env';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetMockStorage } from './setup-env';
import EnvSettingsModal from '../components/EnvSettingsModal.vue';
import { swarmState } from '../services/telemetryService';

function mountEnvSettingsSetup() {
  const comp = EnvSettingsModal as unknown as {
    setup?: (
      props: Record<string, never>,
      ctx: { emit: (...args: any[]) => void; expose: (exposed?: Record<string, any>) => void }
    ) => any;
  };
  assert.equal(typeof comp.setup, 'function', 'EnvSettingsModal.setup should be compiled');
  const emitted: any[] = [];
  const bindings = comp.setup!({}, {
    emit: (...args: any[]) => emitted.push(args),
    expose: () => {},
  });
  return { bindings, emitted };
}

test('provisioning JSON validation rejects malformed JSON, invalid types, incomplete mTLS PEMs, and unpaired artifact creds', async () => {
  resetMockStorage();
  const { bindings } = mountEnvSettingsSetup();

  // 1. Invalid JSON syntax
  await bindings.importProvisioningBundleText('{bad json');
  assert.ok(bindings.modalNotice.value.includes('不是合法的 JSON'));

  // 2. Non-object JSON
  await bindings.importProvisioningBundleText('"just-a-string"');
  assert.ok(bindings.modalNotice.value.includes('内容无效'));

  // 3. mTLS enabled (default) but missing PEM certificates/key
  await bindings.importProvisioningBundleText(JSON.stringify({ host: '192.168.20.113' }));
  assert.ok(bindings.modalNotice.value.includes('缺少有效的 caCertPem / clientCertPem / clientKeyPem'));

  // 4. Unpaired artifactCertPem without artifactKeyPem
  await bindings.importProvisioningBundleText(
    JSON.stringify({
      host: '192.168.20.113',
      useMtls: true,
      caCertPem: '-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----',
      clientCertPem: '-----BEGIN CERTIFICATE-----\nCERT\n-----END CERTIFICATE-----',
      clientKeyPem: '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----',
      artifactCertPem: '-----BEGIN CERTIFICATE-----\nART\n-----END CERTIFICATE-----',
    })
  );
  assert.ok(bindings.modalNotice.value.includes('Artifact 读图证书与私钥必须成对提供'));
});

test('provisioning JSON import applies valid mTLS and plaintext bundles and updates endpoints', async () => {
  resetMockStorage();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;

  try {
    const { bindings } = mountEnvSettingsSetup();

    const fullBundle = {
      schema_version: 'roboguide.mobile-provisioning/v1',
      clusterId: 'rg-field-01',
      host: '192.168.20.113',
      operatorTlsServerName: 'localhost',
      caCertPem: '-----BEGIN CERTIFICATE-----\nOPCA\n-----END CERTIFICATE-----',
      serverCaCertPem: '-----BEGIN CERTIFICATE-----\nSRVCA\n-----END CERTIFICATE-----',
      clientCertPem: '-----BEGIN CERTIFICATE-----\nCLIENT\n-----END CERTIFICATE-----',
      clientKeyPem: '-----BEGIN EC PRIVATE KEY-----\nKEY\n-----END EC PRIVATE KEY-----',
      artifactCertPem: '-----BEGIN CERTIFICATE-----\nARTCERT\n-----END CERTIFICATE-----',
      artifactKeyPem: '-----BEGIN PRIVATE KEY-----\nARTKEY\n-----END PRIVATE KEY-----',
    };

    await bindings.importProvisioningBundleText(JSON.stringify(fullBundle));
    assert.ok(bindings.modalNotice.value.includes('✓ 配网包导入并校验成功'));
    assert.equal(bindings.primaryHostIp.value, '192.168.20.113');
    assert.equal(bindings.securityConfig.value.useMtls, true);
    assert.equal(bindings.securityConfig.value.operatorHttpsUrl, 'https://192.168.20.113:8080');
    assert.equal(bindings.securityConfig.value.missionServiceUrl, 'https://192.168.20.113:8073');
    assert.equal(bindings.securityConfig.value.artifactHttpsUrl, 'https://192.168.20.113:8090');
    assert.equal(bindings.securityConfig.value.hasArtifactKey, true);
    assert.equal(bindings.securityConfig.value.tenantId, 'local');
    assert.equal(swarmState.controllerEndpoint, 'https://192.168.20.113:8080');
    assert.equal(swarmState.modeType, 'REAL');

    // Bundle with explicit tenant_id and empty string clearing
    await bindings.importProvisioningBundleText(
      JSON.stringify({
        host: '192.168.20.113',
        useMtls: false,
        tenant_id: 'team-alpha',
      })
    );
    assert.equal(bindings.securityConfig.value.tenantId, 'team-alpha');

    // Plaintext USB bundle without PEMs preserves custom/default tenantId unless overridden
    await bindings.importProvisioningBundleText(
      JSON.stringify({
        host: '127.0.0.1',
        useMtls: false,
        tenantId: '',
      })
    );
    assert.equal(bindings.securityConfig.value.tenantId, '');
    assert.ok(bindings.modalNotice.value.includes('✓ 配网包导入并校验成功'));
    assert.equal(bindings.securityConfig.value.useMtls, false);
    assert.equal(bindings.securityConfig.value.operatorHttpsUrl, 'http://127.0.0.1:8080');
    assert.equal(swarmState.controllerEndpoint, 'http://127.0.0.1:8080');

    // OpenSSL `-text` headers before -----BEGIN CERTIFICATE----- are stripped cleanly
    await bindings.importProvisioningBundleText(
      JSON.stringify({
        host: '192.168.20.113',
        useMtls: true,
        caCertPem: 'Certificate:\n    Data:\n        Version: 3\n-----BEGIN CERTIFICATE-----\nOPCA\n-----END CERTIFICATE-----',
        serverCaCertPem: 'Certificate:\n    Data:\n-----BEGIN CERTIFICATE-----\nSRVCA\n-----END CERTIFICATE-----',
        clientCertPem: '-----BEGIN CERTIFICATE-----\nCLIENT\n-----END CERTIFICATE-----',
        clientKeyPem: '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----',
      })
    );
    assert.ok(bindings.modalNotice.value.includes('✓ 配网包导入并校验成功'));
    assert.ok(bindings.securityConfig.value.operatorCaCertPem?.startsWith('-----BEGIN CERTIFICATE-----'));
    assert.ok(!bindings.securityConfig.value.operatorCaCertPem?.includes('Data:'));
    assert.ok(bindings.securityConfig.value.serverCaCertPem?.startsWith('-----BEGIN CERTIFICATE-----'));
  } finally {
    globalThis.fetch = origFetch;
  }
});
