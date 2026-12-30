# North Coast Database Portal

## Project Structure

This project is a Cloudflare Workers + Pages deployment for the ECG North Coast District Database.

### Live URLs
- Dashboard: https://ecg-north-coast-district-database.pages.dev/#dash
- API: https://ecg-north-coast-api.ahmedmhawa.workers.dev/

### Folders Structure

- dmin/ - Static admin HTML/JS/CSS dashboard UI
- pages/ - Dashboard page HTML files
- project/ - Project data and Excel files
- worker_src/ - Cloudflare Worker JavaScript source
- scripts/ - Build and deployment scripts
- ssets/ - Project photos and logos
- 	ests/ - Test files

### Development

1. Edit source files in worker_src/src/
2. Run 
pm run deploy or 
px wrangler publish to deploy
3. Photos should be placed in ssets/project_photos/

### Data
- Primary data source: Excel file in project folder
- API serves data via Cloudflare D1 database
- AI assistant uses local dataset + remote training
