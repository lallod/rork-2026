// Android uses the app-wide policy in withPrivateDeviceBackup.cjs. Web stores
// no native event-cover files. iOS resolves the stricter .ios.ts implementation.
export function preparePrivateEventCoverDirectory(_uri: string): void {}
export function protectPrivateEventCoverFile(_uri: string): void {}
