# Axis 2

A suite of web modules behind one sign-in. It starts with **accounts**, the login manager: everyone registers and signs in there, and every other module asks it who is signed in and whether their tier lets them in.

| Module                                                | What it is                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| [accounts](accounts/README.md)                        | Sign-in, registration, tiers, the apps list and the admin panel |
| [accounts-client](packages/accounts-client/README.md) | How a module learns who is signed in (a package, not a service) |

Axis 2 is separate from Axis 1 (`../axis-suite`, Heimdall and its modules). Both can run on the same machine: Axis 2 uses its own ports, cookie, folders and service names, all prefixed `axis2-`.
