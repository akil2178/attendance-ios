# Where the data comes from

| Data | Server and path | Kept on phone |
|---|---|---|
| Password check, tokens | accounts.psgitech.ac.in (Keycloak, realm psgitech) | tokens in memory only |
| Attendance summary | laudea.psgitech.ac.in/sis/attendance/{roll} | no |
| Present / absent hours | /sis/attendance/present/{roll}, /sis/attendance/absent/{roll} | no |
| Subject wise, with OD hours | /sis/attendance/subject/wise/record/{roll} | no |
| OD / exemption applications | /sis/remote/exemptions/{roll} | no |
| Profile | /sis/students/{roll} | no |
| CA marks | /sis/ca/marks/v2/{roll} | no |
| Timetable | /sis/time/table/{node}/{roll} | no |
| Saved roll number and password | iOS Keychain | yes, until "Forget saved login" |

Applying an OD (only when you press Submit and confirm):

- types and sessions: /sis/remote/exemption/types/{roll}, /sis/remote/exemption/sessions/{roll}
- proof PDF: /sis/students/uploadUrl, then an upload to the address it returns
- application: POST /sis/remote/exemption/

The app never withdraws or changes an application. Use the SIS website for that.

OD status codes: NV not verified, PV partially verified, V verified, R rejected, W withdrawn.

The OD percentage in the app is an estimate: the school's "with exemption" hours plus the absent hours
covered by the ODs you tick, divided by hours entered.