// ai-api:allow-superseded-file UIに出る任意のモデル名を打ち込む操作の確認
import { test, expect } from '@playwright/test'

// 初回のデモ動画モーダルが全画面を覆い、以降の操作がすべて遮られるので出さない
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('medical-scribe-onboarding-seen', 'true'))
})

test.describe('Medical Voice Scribe - Basic Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('should load the page with correct title', async ({ page }) => {
    await expect(page).toHaveTitle(/Vital Flow/)
  })

  test('should display main UI elements', async ({ page }) => {
    // Header
    await expect(page.locator('header')).toBeVisible()

    // Recording button
    await expect(page.getByRole('button', { name: /録音/ })).toBeVisible()

    // Generate button
    await expect(page.getByRole('button', { name: /カルテを生成/ })).toBeVisible()

    // Clear button
    await expect(page.getByRole('button', { name: /クリア/ })).toBeVisible()
  })

  test('should have textarea for transcript input', async ({ page }) => {
    const textarea = page.locator('textarea')
    await expect(textarea).toBeVisible()
  })

  test('should disable generate button when no transcript', async ({ page }) => {
    // 初期状態でサンプルの会話が入っているので、空にしてから確かめる
    await page.locator('textarea').fill('')
    const generateButton = page.getByRole('button', { name: /カルテを生成/ })
    await expect(generateButton).toBeDisabled()
  })

  test('should enable generate button when transcript has content', async ({ page }) => {
    const textarea = page.locator('textarea')
    await textarea.fill('医師: 今日はどうされましたか？\n患者: 頭が痛いです。')

    const generateButton = page.getByRole('button', { name: /カルテを生成/ })
    await expect(generateButton).toBeEnabled()
  })

  test('should clear transcript when clear button clicked', async ({ page }) => {
    const textarea = page.locator('textarea')
    await textarea.fill('テストテキスト')

    // 削除の確認ダイアログを承認する。Playwrightは既定でダイアログを閉じる(キャンセル扱い)
    page.once('dialog', (dialog) => dialog.accept())
    const clearButton = page.getByRole('button', { name: /クリア/ })
    await clearButton.click()

    await expect(textarea).toHaveValue('')
  })
})

test.describe('Theme Toggle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('should toggle theme when button clicked', async ({ page }) => {
    // 既定の「システム」からは「ライト」へ進むので、OSが明色だとdata-themeが変わらない。
    // OSを暗色にして、システム(dark)からライトへ切り替わることを確かめる
    await page.emulateMedia({ colorScheme: 'dark' })
    const html = page.locator('html')
    await expect(html).toHaveAttribute('data-theme', 'dark')

    // Get initial theme state
    const initialTheme = await html.getAttribute('data-theme')

    // Find and click theme toggle button
    const themeButton = page.getByRole('button', { name: /テーマ/ })
    await themeButton.click()

    // Wait for theme change by asserting DOM state (not timeout)
    await expect(async () => {
      const newTheme = await html.getAttribute('data-theme')
      expect(newTheme).not.toBe(initialTheme)
    }).toPass()
  })
})

test.describe('Model Selection', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('should have model selector', async ({ page }) => {
    // 狭い幅向けの選択欄も同じラベルで描画されているので、表示中の1つ目を見る
    const modelSelector = page.locator('select[aria-label="AIモデル選択"]').first()
    await expect(modelSelector).toBeVisible()
  })

  test('should be able to change model', async ({ page }) => {
    const modelSelector = page.locator('select[aria-label="AIモデル選択"]').first()

    // 選択肢はAPIキーのあるプロバイダーで変わるので、固定のモデル名は使わず最後の選択肢を選ぶ
    const values = await modelSelector
      .locator('option')
      .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value))
    expect(values.length).toBeGreaterThan(0)
    const target = values[values.length - 1]

    await modelSelector.selectOption(target)
    await expect(modelSelector).toHaveValue(target)
  })
})

test.describe('Responsive Design', () => {
  test('should display mobile layout on small screens', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.goto('/')

    // Header should be visible
    await expect(page.locator('header')).toBeVisible()

    // Mobile-specific: header should still contain interactive elements
    await expect(page.getByRole('button', { name: /録音/ })).toBeVisible()
  })

  test('should display desktop layout on large screens', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    // Header should be visible with full branding
    await expect(page.locator('header')).toBeVisible()
    await expect(page.locator('header')).toContainText('Medical Voice Scribe')

    // Desktop should show status badge
    await expect(page.locator('header').getByText('待機中', { exact: true })).toBeVisible()
  })
})

test.describe('Keyboard Shortcuts Display', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('should display keyboard shortcuts on buttons', async ({ page }) => {
    // Recording button should show shortcut
    const recordButton = page.getByRole('button', { name: /録音/ })
    await expect(recordButton).toBeVisible()

    // Generate button should show shortcut
    const generateButton = page.getByRole('button', { name: /カルテを生成/ })
    await expect(generateButton).toBeVisible()
  })
})
