---
name: 'DukaanIQ Master Design System'
description: 'Bilingual (EN/हिंदी), Indian-first retail intelligence design system built around Forest Green, Saffron, Warm Ivory, and Charcoal for kirana stores, supermarkets, and retail teams.'
---

## Overview

DukaanIQ (_"आपकी दुकान, अब और स्मार्ट।"_ — _Built for Bharat. Powered by Intelligence._) is an AI-powered retail management and business intelligence SaaS built for Indian kirana stores, grocery shops, supermarkets, and small-to-medium retailers.

The visual language blends **international SaaS precision** (clean hierarchy, generous whitespace, tabular financial clarity, disciplined data density) with **authentic Indian retail warmth** (Warm Ivory surfaces, Forest Green trust, and selective Saffron attention cues). The interface serves three distinct application panels—**Shop Owner**, **Staff**, and **Super Admin**—sharing one cohesive system while adapting navigation, permissions, and information density to each role.

### Brand Identity & Official Logo Rules

- **Primary Lockup:** The finalized DukaanIQ logo (`uploads/product_logo-0280d8.png`) combines the rounded Forest Green "D" monogram with the Saffron-and-Ivory shop awning and the `DukaanIQ` wordmark.
- **Strict Preservation:** Never redraw, recolor, distort, add gradients/shadows to, or replace the official logo. Maintain generous clear space around it in sidebars, login screens, and headers.
- **Background Pairing:** Use the standard Forest Green & Saffron lockup on Warm Ivory / light surfaces, and the white & Saffron lockup on deep Forest Green / Charcoal dark surfaces.

### Do's and Don'ts

- **Do** prioritize actionable clarity: today's sales, estimated profit, low-stock alerts, and _Smart Andaza_ (AI demand insights) in plain language.
- **Do** design Light and Dark themes intentionally—Dark mode uses deep Charcoal-tinted surfaces, never an inverted light theme.
- **Don't** overuse Saffron or Forest Green; reserve Saffron for selective highlights, AI insights, and attention badges.
- **Don't** use generic glassmorphism, heavy gradients, decorative illustrations, or tricolour/flag motifs.
- **Don't** make every element a card; use typographic hierarchy, whitespace, and clean 1px borders to separate content.

---

## Colors

The approved DukaanIQ brand palette—**Forest Green** (`#145A43`), **Saffron** (`#E6A23C`), **Warm Ivory** (`#F8F6EF`), and **Charcoal** (`#202923`)—anchors every surface, action, and status indicator across both themes.

- **Forest Green (`#145A43`):** Primary actions, active navigation states, key interactive controls, and brand highlights.
- **Saffron (`#E6A23C`):** Selective accents, _Smart Andaza_ AI insights, attention indicators, and subtle badges.
- **Warm Ivory (`#F8F6EF`):** Light-theme canvas background and soft content surfaces.
- **Charcoal (`#202923`):** Primary light-theme typography and deep dark-theme foundation.

```yaml
colors:
  forest-green: '#145A43'
  saffron: '#E6A23C'
  warm-ivory: '#F8F6EF'
  charcoal: '#202923'
  light:
    primary: '#145A43'
    on-primary: '#FFFFFF'
    primary-container: '#E3EFEA'
    on-primary-container: '#0B3B2B'
    secondary: '#835500'
    on-secondary: '#FFFFFF'
    secondary-container: '#FDF1DC'
    on-secondary-container: '#5A3A00'
    background: '#F8F6EF'
    on-background: '#202923'
    surface: '#FFFFFF'
    surface-dim: '#EFECE3'
    surface-container-low: '#FBF9F4'
    surface-container: '#F4F1E8'
    surface-container-high: '#EAE6DC'
    on-surface: '#202923'
    on-surface-variant: '#4A554E'
    outline: '#727D76'
    outline-variant: '#D6D3C9'
    success: '#15803D'
    on-success: '#FFFFFF'
    success-container: '#DCFCE7'
    on-success-container: '#14532D'
    warning: '#904D00'
    on-warning: '#FFFFFF'
    warning-container: '#FEF3C7'
    on-warning-container: '#78350F'
    error: '#BA1A1A'
    on-error: '#FFFFFF'
    error-container: '#FEE2E2'
    on-error-container: '#7F1D1D'
  dark:
    primary: '#63B995'
    on-primary: '#002B1D'
    primary-container: '#145A43'
    on-primary-container: '#D2F4E5'
    secondary: '#E6A23C'
    on-secondary: '#2B1900'
    secondary-container: '#4A320C'
    on-secondary-container: '#FFE0B2'
    background: '#131915'
    on-background: '#E6ECE8'
    surface: '#1A221D'
    surface-dim: '#0F1411'
    surface-container-low: '#1E2721'
    surface-container: '#242E28'
    surface-container-high: '#2C3831'
    on-surface: '#E6ECE8'
    on-surface-variant: '#A8B3AC'
    outline: '#6E7A73'
    outline-variant: '#2F3A33'
    success: '#5EBF74'
    on-success: '#003012'
    success-container: '#0E3B1D'
    on-success-container: '#BBF7D0'
    warning: '#F5B04C'
    on-warning: '#3B1E00'
    warning-container: '#452A06'
    on-warning-container: '#FDE68A'
    error: '#F87171'
    on-error: '#450A0A'
    error-container: '#5C1414'
    on-error-container: '#FECACA'
```

---

## Typography

DukaanIQ gives equal craft to **English** (`Inter`) and **Hindi** (`Noto Sans Devanagari`), paired with `JetBrains Mono` for SKUs, GSTINs, invoice numbers, and tabular metrics.

- **Bilingual Line Height & Sizing:** Devanagari matras require slightly taller vertical clearance; body styles use `1.5–1.6` line-height and buttons include generous vertical padding so Hindi labels (`फटाफट बिल`, `स्मार्ट अंदाज़ा`) never clip.
- **Tabular Numerals:** Financial figures (`₹1,25,000`), quantities, and dates (`DD/MM/YYYY`) use `tabular-nums` for crisp column alignment in tables and POS bills.

```yaml
typography:
  display-lg:
    fontFamily: 'Inter'
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: 'Inter'
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: 'Inter'
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: 'Inter'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.1px
  title-md:
    fontFamily: 'Inter'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: 'Inter'
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: 'Inter'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: 'Inter'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: 'Inter'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: 'Inter'
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: 'Inter'
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  hindi-headline:
    fontFamily: 'Noto Sans Devanagari'
    fontSize: 22px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: 0px
  hindi-body:
    fontFamily: 'Noto Sans Devanagari'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  mono-md:
    fontFamily: 'JetBrains Mono'
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

---

## Layout & Spacing

DukaanIQ uses a **4px base unit** with an **8px primary rhythm**.

- **Desktop (`>= 1280px`):** Collapsible left sidebar (`248px` expanded / `72px` collapsed), `64px` top utility bar (search, _Fatafat Bill_ quick action, `EN | हिंदी` switcher, `Light / Dark / System` theme switcher, profile), and a 12-column fluid workspace grid (`24px` gutters, max-width `1440px`).
- **Tablet (`768px – 1279px`):** Compact icon-rail or slide-over drawer navigation, 8-column grid (`16px` gutters), and horizontally scrollable data tables with sticky primary columns.
- **Mobile (`< 768px`):** Bottom navigation bar for top 4 actions + "More" sheet, 4-column grid (`12px` gutters), `44px` minimum touch targets, stacked card-rows replacing dense tables, and a thumb-friendly _Fatafat Bill_ POS bar.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
  sidebar-width: 248px
  header-height: 64px
```

---

## Elevation & Depth

Hierarchy relies on **tonal surface contrast and crisp 1px borders** (`outline-variant`) rather than heavy drop shadows.

- **Base Canvas:** Warm Ivory (`#F8F6EF`) in Light mode; deep Charcoal (`#131915`) in Dark mode.
- **Primary Cards & Tables:** Elevated white (`#FFFFFF`) in Light mode and `#1A221D` in Dark mode with a `1px` `outline-variant` border and subtle ambient shadow (`0 1px 2px rgba(32, 41, 35, 0.04)`).
- **Interactive Overlays (Dropdowns, Modals, Toasts):** Higher surface contrast with a soft diffused shadow (`0 12px 32px -4px rgba(32, 41, 35, 0.12)` in Light mode; `0 12px 32px -4px rgba(0, 0, 0, 0.45)` in Dark mode).

---

## Shapes

Corners are **calm, structured, and approachable**—never pill-bloated or harshly sharp.

- **Inputs, Buttons & Table Rows:** `8px` (`DEFAULT`) for crisp SaaS precision.
- **Cards, Modals & Containers:** `12px` (`md`) to `16px` (`lg`).
- **Status Badges & Language Switcher:** `6px` (`sm`) or `9999px` (`full`) for compact pills.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

---

## Motion & Micro-interaction

Motion is **fast, purposeful, and never decorative**—built for high-frequency retail billing and daily store operations.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

---

## Voice & Content Strategy

- **Tone:** Clear, trustworthy, practical, and encouraging—never robotic or overly technical.
- **Bilingual Parity (`EN | हिंदी`):** Use natural Indian Hindi & Hinglish instead of stiff literal translations (e.g., _Fatafat Bill / फटाफट बिल_, _Mera Stock / मेरा स्टॉक_, _Smart Andaza / स्मार्ट अंदाज़ा_, _Grahak / ग्राहक_, _Munafa / मुनाफा_, _Udhaar / उधार_).
- **Indian Localization:**
  - Currency: `₹` with Indian numbering (`₹1,250`, `₹1,25,000`, `₹12,50,000`).
  - Dates & Timezone: `DD/MM/YYYY` in `Asia/Kolkata` (IST).
  - Units: `kg`, `g`, `litre`, `ml`, `piece`, `dozen`, `packet`, `carton`, `box`.
  - Phone Numbers: `+91 98765 43210`.
  - Sample Products & Stores: _Amul Taaza Milk 500ml_, _Aashirvaad Atta 5kg_, _Parle-G Gold_, _Tata Salt 1kg_, _Fortune Sunflower Oil 1L_, _Maggi 70g_, _Tata Tea Gold_ at _Sharma General Store_, _Gupta Kirana Store_, _Verma Supermart_.
- **AI Transparency (_Smart Andaza_):** Present recommendations in plain language distinguishing historical sales from forecasts (e.g., _"Maggi 70g demand may increase next week. Consider restocking ~40 packets."_ / _"Maggi 70g की बिक्री अगले सप्ताह बढ़ने की संभावना है। लगभग 40 पैकेट दोबारा मंगाने पर विचार करें।"_).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
