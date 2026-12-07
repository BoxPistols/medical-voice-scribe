import { test, expect } from '@playwright/test'

// 実ブラウザでしか確かめられない操作の流れだけを置く。
// 幅ごとの見た目はVRT、色とフォントサイズは単体テストが受け持つ。

test.beforeEach(async ({ page }) => {
  // 初回のデモ動画モーダルが全画面を覆い、以降の操作がすべて遮られるので出さない
  await page.addInitScript(() => localStorage.setItem('medical-scribe-onboarding-seen', 'true'))
  await page.goto('/')
})

test('ページが開き、主要な操作が出る', async ({ page }) => {
  await expect(page).toHaveTitle(/Vital Flow/)
  await expect(page.locator('header')).toBeVisible()
  await expect(page.getByRole('button', { name: /録音/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /カルテを生成/ })).toBeVisible()
})

test('会話が空ならカルテを生成できず、入力すると生成できる', async ({ page }) => {
  const textarea = page.locator('textarea')
  const generateButton = page.getByRole('button', { name: /カルテを生成/ })

  // 初期状態でサンプルの会話が入っているので、空にしてから確かめる
  await textarea.fill('')
  await expect(generateButton).toBeDisabled()

  await textarea.fill('医師: 今日はどうされましたか？\n患者: 頭が痛いです。')
  await expect(generateButton).toBeEnabled()
})

test('クリアは確認のうえで入力を消す', async ({ page }) => {
  const textarea = page.locator('textarea')
  await textarea.fill('テストテキスト')

  // Playwrightは既定でダイアログをキャンセルするので、承認する
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: /クリア/ }).click()

  await expect(textarea).toHaveValue('')
})

test('テーマを切り替えられる', async ({ page }) => {
  // 既定の「システム」からは「ライト」へ進むので、OSが明色だとdata-themeが変わらない。
  // OSを暗色にして、システム(dark)からライトへ切り替わることを確かめる
  await page.emulateMedia({ colorScheme: 'dark' })
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')

  await page.getByRole('button', { name: /テーマ/ }).click()

  await expect(html).not.toHaveAttribute('data-theme', 'dark')
})
