# Kurdish Dating & Social App

## Overview
A Kurdish Dating & Social mobile app built with Expo / React Native (web preview via Metro + proxy). The app is a feature-rich social platform with feeds, swipe discovery, messaging, notifications, and admin tools.

## Architecture

- **Framework**: Expo SDK 54 with Expo Router (file-based routing)
- **Language**: TypeScript
- **Package Manager**: bun
- **UI**: React Native + React Native Web (for browser preview)
- **State Management**: React Query (@tanstack/react-query) + React Context (Zustand available)
- **Styling**: React Native StyleSheet with theme system

## Project Structure

```
expo/                    # Main Expo app
  app/                   # Expo Router file-based routes
    (tabs)/              # Tab layout
      (feed)/            # Feed tab (index + discover)
      swipe/             # Swipe/discover tab
      messages/          # Chat/messages tab
      notifications/     # Notifications tab
      profile/           # Profile tab
    admin/               # Admin panel screens
    admin-dashboard.tsx  # Admin dashboard
  components/            # Shared UI components
  constants/             # Colors, access-control, profile configs
  contexts/              # React context providers (Theme, AppAccess, AppData)
  mocks/                 # Mock data (users, posts, stories, events, groups, etc.)
  assets/images/         # App icons and splash screen
  proxy.js               # HTTP proxy: port 5000 -> 8081 (for Replit preview)
  start.sh               # Startup script: launches Expo web + proxy
```

## Running the App

The workflow `Start application` runs `bash /home/runner/workspace/expo/start.sh` which:
1. Starts Expo web dev server on port 8081 (Metro bundler)
2. Waits for Metro to be ready
3. Starts a Node.js HTTP proxy on port 5000 → 8081

The Replit preview pane connects to port 5000.

## Key Features

- **Feed**: Social feed with stories, posts, trending topics, suggested groups
- **Swipe/Discover**: Tinder-style profile swiping
- **Messages**: Chat conversations
- **Notifications**: Activity alerts
- **Profile**: User profile management
- **Admin**: Admin dashboard with groups, events, users, and moderation management
- **Themes**: Multiple color themes (Friendzy, etc.)
- **Roles**: Role-based access (member, editor, admin, super_admin)

## Shared Components

- **`expo/components/KurdLoveHeader.tsx`** — Unified header used on Feed, Messages, Marketplace, and Events. Handles safe-area insets internally. Accepts an optional `right` prop for action buttons (used by Marketplace for the "Legg ut" button). All per-page header variants have been removed.

## Development Notes

- Hot Module Reloading (HMR) is enabled — code changes auto-reload in browser
- The app uses mock data by default (`dataSourceMode: 'demo'`)
- Web-specific insets: 67px top, 34px bottom (per Expo skill guidelines)
- Assets are served directly from Metro bundler
