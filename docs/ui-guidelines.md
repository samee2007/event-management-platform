# Frontend & UI/UX Guidelines (Initial Draft)

> **Status:** INITIAL DESIGN — PLANNED SPECIFICATION
> **Notice:** Do NOT build UI screens or frontend components in Phase 0. This document sets the standards for styling, component architecture, state management, and accessibility for Phase 2.

---

## 🎨 Visual Philosophy & Principles

The Centralized College Society Event Management Platform serves a diverse student body, society leaders, and faculty administrators. The visual identity must feel modern, premium, intuitive, and responsive on any device—from smartphones running on campus Wi-Fi to high-resolution desktop displays in faculty offices.

---

## 📱 1. Mobile-First & PWA-Oriented Experience
- **Mobile First Approach:** 80%+ of student interactions (discovering events, viewing tickets, checking registrations) occur on smartphones.
- **PWA Capabilities:** The application must support Progressive Web App (PWA) manifests, service workers for offline asset caching, and an "Add to Home Screen" experience.
- **Touch Ergonomics:** Buttons and interactive touch targets must have a minimum size of 44x44px. Critical actions (e.g., registration button, calendar export) must be easily accessible within thumb reach.

---

## 🚪 2. Separate Role-Based Login Interfaces
As mandated by the project requirements (Section 9 & 11.1 #1):
- **Distinct Login Portals:** The application features **separate login entry points and distinct visual interfaces** for Student, Community Head, and Admin rather than a single shared login screen.
- **Role-Appropriate Visual Context:**
  - *Student Portal:* Focuses on institutional email login, discoverability, student registration, and quick mobile authentication.
  - *Community Head Portal:* Focuses on club management credentials, draft submission workflows, and event roster oversight.
  - *Admin Portal:* Elevated institutional security styling, administrative credential inputs, and governance orientation.

---

## 🏛️ 3. Homepage & Dedicated Community Pages (Themed & Dynamic)
As mandated by the project requirements (Section 10.12 & 11.2 #8, #9):

### A. Dynamic Homepage Navigation
- The platform homepage provides an institutional overview and **dynamic navigation to all active societies** (e.g., Coding Society, Cultural Society, Literary Society, Quiz Society, Photography Society, Entrepreneurship Society).
- The society directory on the homepage is rendered dynamically from the database (configured by Admin) and must **never be hard-coded**.

### B. Dedicated Community-Themed Pages
- Selecting a society navigates to that society's dedicated community page, displaying its profile, mission, Community Heads, upcoming/ongoing/completed events, and a prominent "Notify Me" follow button.
- Each community page must carry a **visually distinct theme/branding** related to that community, ensuring it feels personalized while remaining unified within the platform.

### C. Reusable Theme Configuration Architecture
- To prevent duplicating code across 6–7+ societies, the UI architecture must use a **reusable theme configuration model** rather than hard-coded page designs:
  - Communities store styling tokens in `communities.theme_config` (e.g., `{ "primaryAccent": "#2563EB", "accentSoft": "#EFF6FF", "heroStyle": "gradient-tech", "badgeVariant": "blue" }`).
  - The frontend applies these tokens dynamically using CSS custom properties (`var(--community-accent)`) within a unified `CommunityPageLayout` component.

---

## 🧭 4. Responsive Layout & Clear Navigation
- **Breakpoints:**
  - Mobile: `< 640px` (single column, sticky bottom navigation or clean drawer).
  - Tablet: `640px - 1024px` (adaptive multi-column, collapsed sidebar).
  - Desktop: `> 1024px` (structured multi-column, persistent navigation sidebar for organizers/admins).
- **Navigation Hierarchy:**
  - Students: Quick access to "Discover Events", "Societies Directory", "My Events", "My Certificates", and "Profile".
  - Community Heads: Dedicated dashboard for "My Society Events", "Attendee Rosters", and "Feedback Summary".
  - Administrators: Administrative menu for "Approval Queue", "Societies", "User Roster", and "Campus Analytics".

---

## 🔠 5. Typography & Spacing System
- **Typography:**
  - Primary Font: Modern, legible sans-serif (e.g., Inter, Plus Jakarta Sans, Outfit via Google Fonts).
  - Scale:
    - `H1` (Page Headers): 2rem (32px), Font Weight 700
    - `H2` (Section Titles): 1.5rem (24px), Font Weight 600
    - `H3` (Card Titles): 1.25rem (20px), Font Weight 600
    - Body: 1rem (16px), Font Weight 400, Line Height 1.5
    - Small/Caption: 0.875rem (14px), Font Weight 400/500
- **Spacing Scale:** Standard 4px/8px grid system (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`) to preserve visual rhythm across all views.

---

## ♿ 6. Accessible & Intuitive Forms
- **Explicit Labels:** Every form input must have a persistent `<label>` element with matching `htmlFor` and `id`.
- **Clear Field Indicators:** Mark required fields with both text and visual indicators; provide inline helper text where formatting is required.
- **Instant Validation:** Validate inputs on blur or before submission.
- **Keyboard Navigation:** Full focus-trap in modals, logical tab order, and clear `:focus-visible` outline rings for keyboard and screen-reader accessibility (WCAG 2.1 AA compliant).

---

## 🔄 7. Mandatory UI State Handling

Every data-driven view and interactive component must explicitly handle four distinct states:

### A. Loading State
- Use skeleton loaders matching the target layout (e.g., event card skeletons) for page loads.
- Display a spinner or loader state and disable buttons during form submissions (e.g., `Registering...`, `Submitting Feedback...`) to prevent accidental duplicate clicks.

### B. Empty State
- When a search returns no events, or when a student has zero registrations, render a welcoming, informative empty state.
- Include a relevant vector illustration/icon, a descriptive explanation, and a clear Call to Action (CTA) (e.g., *"Explore Societies"*).

### C. Error State
- Provide human-friendly, actionable error messages with clear error codes (e.g., identifying conflicting events on `EVENT_TIME_CONFLICT`).
- Provide a clear "Retry" button. Field-specific errors must appear directly beneath the erroneous input.

### D. Success Feedback
- Confirm high-stakes actions immediately:
  - Event registration confirmed: Toast notification + instant change of CTA to *"Registered"* with an *"Add to Calendar"* action.
  - Community followed: Instant feedback confirming *"You will now be notified when new events are published"*.
  - Event draft submitted: Confirmation banner indicating the event is pending Admin approval.

---

## 🧩 8. Consistent Component Reuse
- Build atomic, reusable components before assembling complex views:
  - `Button` (Primary, Secondary, Outline, Danger, Ghost variants with loading states).
  - `Badge` / `Tag` (Status indicators: `Draft`, `Pending Approval`, `Published`, `Completed`, `Cancelled`).
  - `CommunityBadge` / `SocietyPill` (Dynamic community label using theme tokens).
  - `Modal` / `Dialog` (Accessible backdrop with focus management and Esc key dismissal).
  - `EventCard` (Standard card showing banner, date/time badge, society pill, title, seat availability progress bar, and "Add to Calendar").
  - `Toast` (Global, dismissible notification alerts).
