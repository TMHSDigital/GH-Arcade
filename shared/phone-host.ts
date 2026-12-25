/**
 * The service that pairs a friend's phone with the second seat of a two-player game, or null to leave
 * phones out of the arcade: no option in the pause menu, no extra page in the build, nothing from outside.
 *
 * 'https://controller.plus' offers them. That is a decision for whoever runs the site, not a preference:
 * the build then has one more page, phone.html, whose own policy lets in that service's code, as the
 * service serves it on the day (build/phone-page.ts). The code runs apart from the arcade, and only once
 * a player has asked for it.
 */
export const PHONE_HOST: string | null = null;
