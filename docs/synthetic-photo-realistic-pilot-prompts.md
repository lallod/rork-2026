# Realistic Synthetic Photo Pilot

This pilot replaces the illustrative synthetic image pool with realistic, fictional, non-real profile photos.

## Pilot Scope

- 40 synthetic people
- 160 total images
- 20 women and 20 men
- Age distribution:
  - 18-22: 6 people
  - 23-29: 20 people
  - 30-36: 10 people
  - 37-45: 4 people
  - 46+: 0 people
- 4 photos per person:
  - primary portrait
  - diaspora lifestyle
  - Kurdish culture / Newroz / traditional style
  - full body / activity / style

## Approved Direction Preview

The first approved visual direction preview is stored at:

```text
docs/assets/synthetic-photo-pilot/realistic-pilot-preview-contact-sheet.png
```

This preview is not the final production pool. It is a visual quality target for the separate person/photo generation.

## Full Production Target

- 450 synthetic people
- 1,800 unique images
- 225 women and 225 men
- Age distribution:
  - 18-22: 70 people
  - 23-29: 210 people
  - 30-36: 110 people
  - 37-45: 50 people
  - 46-55: 10 people
  - 56+: 0 people

## Quality Rules

- Every image must be photorealistic and look like a normal dating-app photo.
- Every person must be fictional and non-real.
- No celebrity resemblance, no watermarks, no text, no logos.
- No minors.
- No sexualized images.
- No confusing group photos.
- Same synthetic person must stay visually consistent across their 4 images.
- Kurdish style should feel natural: diaspora fashion first, traditional/Newroz details in a controlled share of images.
- Real users continue to use their own uploaded photos. These images are only for internally flagged synthetic profiles.

## Manifest

The generated CSV is:

```text
docs/synthetic-photo-realistic-pilot-manifest.csv
```

Each row is one image prompt and target filename.

## Validation

Regenerate the pilot plan:

```powershell
pnpm synthetic:photo-pool:realistic-pilot-plan
```

Validate the manifest and preview:

```powershell
pnpm synthetic:photo-pool:realistic-pilot-check
```

After the 160 individual `.webp` pilot images exist in the image directory, require every file:

```powershell
pnpm synthetic:photo-pool:realistic-pilot-check -- --require-images
```

Default pilot image directory:

```text
sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot
```
