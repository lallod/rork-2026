export type PlanPriority = 'high' | 'medium' | 'low';
export type PlanStatus = 'pending' | 'in_progress' | 'done';

export interface PlanTask {
  id: string;
  title: string;
  description: string;
  owner: 'design' | 'frontend' | 'product' | 'qa' | 'data';
  priority: PlanPriority;
  status: PlanStatus;
  estimateDays: number;
}

export interface PlanPhase {
  id: string;
  title: string;
  goal: string;
  tasks: PlanTask[];
}

export const finishPlan: PlanPhase[] = [
  {
    id: 'foundation',
    title: 'Phase 1: Foundation & UX consistency',
    goal: 'Lock visual system, spacing rules, and global navigation behavior.',
    tasks: [
      {
        id: 'theme-audit',
        title: 'Theme token audit and cleanup',
        description:
          'Ensure every screen uses one Friendzy-style token system (colors, radius, spacing, shadow).',
        owner: 'design',
        priority: 'high',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'layout-rules',
        title: 'Apply full-height edge-to-edge layout standard',
        description:
          'Remove white flashes, avoid large empty gaps, and keep compact vertical rhythm on all key screens.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'header-system',
        title: 'Global header strategy',
        description:
          'Keep default header disabled and use custom minimal top bars only where needed.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 1,
      },
    ],
  },
  {
    id: 'core-flow',
    title: 'Phase 2: Core dating flows',
    goal: 'Finalize the complete journey from onboarding to match and chat.',
    tasks: [
      {
        id: 'onboarding-auth',
        title: 'Polish onboarding and auth',
        description:
          'Finish welcome/auth/profile setup with clear primary CTA, skip path, and session restore.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'swipe-rules',
        title: 'Enforce like/dislike source rules',
        description:
          'Allow like/dislike only in swipe flow; disable those actions in feed/discovery/groups profile opens.',
        owner: 'product',
        priority: 'high',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'profile-separation',
        title: 'Separate social profile vs dating profile context',
        description:
          'Keep social profile browsing distinct from swipe-intent profile evaluation.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 3,
      },
      {
        id: 'chat-polish',
        title: 'Chat experience polish',
        description:
          'Improve thread list quality, typing states, and message composer interaction quality.',
        owner: 'frontend',
        priority: 'medium',
        status: 'pending',
        estimateDays: 2,
      },
    ],
  },
  {
    id: 'profile-depth',
    title: 'Phase 3: Rich profile system',
    goal: 'Deliver complete profile depth with privacy controls and cultural context.',
    tasks: [
      {
        id: 'profile-fields',
        title: 'Complete profile data model',
        description:
          'Add all dating-relevant fields plus Kurdish culture fields where applicable.',
        owner: 'data',
        priority: 'high',
        status: 'pending',
        estimateDays: 3,
      },
      {
        id: 'visibility-controls',
        title: 'Visibility controls per section',
        description:
          'Per-field visibility: everyone, premium-only, or hidden.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 3,
      },
      {
        id: 'premium-gates',
        title: 'Premium lock UX',
        description:
          'Show clean lock states and upsell moments when users hit premium-only profile sections.',
        owner: 'product',
        priority: 'medium',
        status: 'pending',
        estimateDays: 2,
      },
    ],
  },
  {
    id: 'quality-release',
    title: 'Phase 4: Quality, performance, and release readiness',
    goal: 'Ship a stable, polished, and testable app.',
    tasks: [
      {
        id: 'state-cleanup',
        title: 'State consistency and loading/error handling',
        description:
          'Use consistent patterns for loading, empty, and error states across tabs and detail pages.',
        owner: 'frontend',
        priority: 'high',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'motion-pass',
        title: 'Micro-interactions pass',
        description:
          'Button press feedback, card transitions, and subtle animated affordances for premium feel.',
        owner: 'design',
        priority: 'medium',
        status: 'pending',
        estimateDays: 2,
      },
      {
        id: 'qa-pass',
        title: 'Cross-platform QA pass (iOS/Android/Web)',
        description:
          'Validate layouts, gestures, safe areas, list performance, and route transitions.',
        owner: 'qa',
        priority: 'high',
        status: 'pending',
        estimateDays: 3,
      },
      {
        id: 'analytics',
        title: 'Core analytics events',
        description:
          'Track onboarding completion, swipe actions, profile views, matches, and chat starts.',
        owner: 'product',
        priority: 'medium',
        status: 'pending',
        estimateDays: 1,
      },
    ],
  },
];

export const releaseChecklist: string[] = [
  'All screens use consistent Friendzy theme tokens',
  'No default large headers; custom top bars only where needed',
  'No blank/white flashes during navigation transitions',
  'Swipe-only like/dislike rule is enforced',
  'Profile privacy controls are fully functional',
  'All critical flows have loading/empty/error states',
  'No TypeScript or lint errors in modified files',
];
