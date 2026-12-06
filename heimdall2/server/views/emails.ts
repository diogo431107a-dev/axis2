// The emails Heimdall 2 sends. Plain text only.
import type { Mail } from "../mail.ts";

const SIGNATURE = "\n\n— Axis\nThis email was sent automatically by Heimdall 2, the Axis sign-in service.";

export function confirmMail(to: string, name: string, link: string): Mail {
  return {
    to,
    subject: "Confirm your email for Axis",
    text: `Hello ${name},\n\nOpen this link to confirm your email and finish creating your Axis account:\n\n${link}\n\nIt works for 24 hours. If you didn't create an account, ignore this email and nothing will happen.${SIGNATURE}`,
  };
}

export function alreadyRegisteredMail(to: string, publicUrl: string): Mail {
  return {
    to,
    subject: "Someone tried to register with your email",
    text: `Hello,\n\nSomeone tried to create an Axis account with this email address, which already has one. If it was you, sign in at ${publicUrl} instead. If you forgot your password, use "Forgot your password?" there.\n\nIf it wasn't you, there's nothing to do: no account was created.${SIGNATURE}`,
  };
}

export function resetMail(to: string, name: string, link: string): Mail {
  return {
    to,
    subject: "Reset your Axis password",
    text: `Hello ${name},\n\nOpen this link to choose a new password:\n\n${link}\n\nIt works once, for one hour. If you didn't ask for it, ignore this email: your password stays as it is.${SIGNATURE}`,
  };
}

export function welcomeMail(to: string, name: string, username: string, link: string): Mail {
  return {
    to,
    subject: "Your Axis account is ready",
    text: `Hello ${name},\n\nAn Axis account was made for you. Your username is ${username}.\n\nOpen this link to choose your password:\n\n${link}\n\nIt works once, for 7 days.${SIGNATURE}`,
  };
}

export function emailChangeMail(to: string, name: string, link: string): Mail {
  return {
    to,
    subject: "Confirm your new email for Axis",
    text: `Hello ${name},\n\nOpen this link to use this address for your Axis account:\n\n${link}\n\nIt works for 24 hours. If you didn't ask for it, ignore this email.${SIGNATURE}`,
  };
}

export function emailChangeNoticeMail(to: string, name: string, newEmail: string): Mail {
  return {
    to,
    subject: "Your Axis email is being changed",
    text: `Hello ${name},\n\nSomeone signed in to your Axis account asked to change its email to ${newEmail}. The change happens when the link sent there is opened.\n\nIf it wasn't you, sign in, change your password, and sign out every other device on the Account page.${SIGNATURE}`,
  };
}

export function emailInUseMail(to: string): Mail {
  return {
    to,
    subject: "This email already has an Axis account",
    text: `Hello,\n\nSomeone asked to move another Axis account to this email address, but it already belongs to an account. Nothing was changed.${SIGNATURE}`,
  };
}
