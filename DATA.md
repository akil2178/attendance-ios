# Where the data comes from

| Data | Server and path | Kept on phone |
|---|---|---|
| Password check, tokens | accounts.psgitech.ac.in (Keycloak, realm psgitech) | refresh token in the secure store |
| Attendance summary | laudea.psgitech.ac.in/sis/attendance/{roll} | last copy, until logout |
| Present / absent hours | /sis/attendance/present/{roll}, /sis/attendance/absent/{roll} | last copy, until logout |
| Subject wise, with OD hours | /sis/attendance/subject/wise/record/{roll} | last copy, until logout |
| OD / exemption applications | /sis/remote/exemptions/{roll} | last copy, until logout |
| Profile | /sis/students/{roll} | last copy, until logout |
| CA marks | /sis/ca/marks/v2/{roll} | last copy, until logout |
| Timetable | /sis/time/table/{node}/{roll} | last copy, until logout |
| Saved roll number and password | Phone secure store (Keychain / Keystore), if Stay logged in is on | yes, until Log out |

Applying an OD (only when you press Send to college and confirm):

- types and sessions: /sis/remote/exemption/types/{roll}, /sis/remote/exemption/sessions/{roll}
- proof PDF: /sis/students/uploadUrl, then an upload to the address it returns
- application: POST /sis/remote/exemption/

The app never withdraws or changes an application. Use the SIS website for that.

OD status codes: NV not verified, PV partially verified, V verified, R rejected, W withdrawn.

"If pending OD is approved" is an estimate by the app: the school's "with exemption" hours plus the absent hours
covered by pending ODs, divided by hours entered.
