import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// axeの検査と、キーボードの挙動だけを置く。
// コントラストはDOMから測るとグラデーションの背景で読み誤るので、トークンの値から計算する単体テストに任せる。
// roleやaria属性の有無もaxeが見るので、個別には確かめない。

test.beforeEach(async ({ page }) => {
  // 初回のデモ動画モーダルが全画面を覆い、以降の操作がすべて遮られるので出さない
  await page.addInitScript(() => localStorage.setItem('medical-scribe-onboarding-seen', 'true'));
  await page.goto('/');
  await expect(page.locator('header')).toBeVisible();
});

async function openHelpModal(page: Page) {
  await page.getByRole('button', { name: 'ヘルプを表示' }).first().click();
  await expect(page.locator('[data-testid="help-modal-header"]')).toBeVisible();
}

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .disableRules([
      'audio-caption', // マイク/音声認識はブラウザ環境で動作しないため除外
    ])
    .analyze();

  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `[${v.impact}] ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, 'WCAG AA critical/serious violations').toEqual([]);
}

test('トップページにWCAG AAのcritical/serious違反がない', async ({ page }) => {
  await expectNoSeriousViolations(page);
});

test('ヘルプモーダルにWCAG AAのcritical/serious違反がない', async ({ page }) => {
  await openHelpModal(page);
  await expectNoSeriousViolations(page);
});

test('ヘルプモーダルはフォーカスを閉じ込め、Escapeで閉じる', async ({ page }) => {
  await openHelpModal(page);

  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
  }
  const isInsideModal = await page.evaluate(
    () => document.activeElement?.closest('[role="dialog"]') != null,
  );
  expect(isInsideModal, 'Focus should stay inside the dialog').toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="help-modal-header"]')).toBeHidden();
});

test('時計モードでポモドーロを開始できる状態になる', async ({ page }) => {
  await page.getByRole('button', { name: '時計モードに切替', exact: true }).click();
  await page.getByRole('button', { name: 'ポモドーロ', exact: true }).click();

  await expect(page.getByText('作業中')).toBeVisible();
  await expect(page.getByRole('button', { name: 'スタート', exact: true })).toBeEnabled();
});
