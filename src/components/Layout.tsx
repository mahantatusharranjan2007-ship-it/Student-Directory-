import { useState } from 'react';
import { Outlet, Link } from 'react-router-dom';
import { LogIn, LogOut, Settings, CloudUpload, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import { DEVELOPER_EMAILS } from '../constants';
import { dataService, MigrationResult } from '../lib/dataService';

export default function Layout() {
  const { user, authError, clearAuthError, login, logout } = useAuth();
  const { isEditingDisabled, toggleEditProfile } = useSettings();
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationResult, setMigrationResult] = useState<MigrationResult | null>(null);

  const isDeveloper = DEVELOPER_EMAILS.includes(user?.email || '');

  const handleMigrateToCloudinary = async () => {
    if (isMigrating) return;
    setIsMigrating(true);
    setMigrationResult(null);
    try {
      const result = await dataService.migrateAllBase64ToCloudinary();
      setMigrationResult(result);
    } finally {
      setIsMigrating(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col">
      <header className="bg-indigo-600 text-white shadow-md sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <Link to="/" className="flex items-center space-x-3 hover:opacity-80 transition-opacity">
              <img 
                src="https://dduniversity.ac.in/wp-content/uploads/2024/02/DD-Logo-2.png" 
                alt="Dharanidhar University Logo" 
                className="h-10 w-auto bg-white rounded-full p-1"
              />
              <div className="flex flex-col">
                <span className="font-bold text-lg leading-tight tracking-tight">Dharanidhar University</span>
                <span className="text-xs font-medium text-indigo-200">BSc Hons Chemistry • Class of 2024-27</span>
              </div>
            </Link>
            <div className="flex items-center space-x-2 sm:space-x-3">
              {isDeveloper && (
                <>
                  <button
                    onClick={handleMigrateToCloudinary}
                    disabled={isMigrating}
                    className="flex items-center space-x-2 text-sm font-medium px-3 py-2 rounded-md transition-colors bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60"
                    title="Upload existing Firestore base64 photos to Cloudinary"
                  >
                    <CloudUpload className="w-4 h-4" />
                    <span className="hidden md:inline">{isMigrating ? 'Migrating...' : 'Migrate Photos'}</span>
                  </button>
                  <button
                    onClick={toggleEditProfile}
                    className={`flex items-center space-x-2 text-sm font-medium px-3 py-2 rounded-md transition-colors ${!isEditingDisabled ? 'bg-indigo-700' : 'bg-red-700'}`}
                    title={!isEditingDisabled ? "Disable Edit Profile" : "Enable Edit Profile"}
                  >
                    <Settings className="w-4 h-4" />
                    <span className="hidden sm:inline">{!isEditingDisabled ? "Edit Enabled" : "Edit Disabled"}</span>
                  </button>
                </>
              )}
              {user ? (
                <button 
                  onClick={logout}
                  className="flex items-center space-x-2 text-sm font-medium hover:bg-indigo-700 px-3 py-2 rounded-md transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              ) : (
                <button 
                  onClick={login}
                  className="flex items-center space-x-2 text-sm font-medium hover:bg-indigo-700 px-3 py-2 rounded-md transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span className="hidden sm:inline">Sign In</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {authError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-3 text-sm text-red-900">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <span className="font-medium">{authError}</span>
            <button
              onClick={clearAuthError}
              className="p-1 rounded hover:bg-black/5"
              aria-label="Dismiss sign-in error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {migrationResult && (
        <div className={`border-b px-4 py-3 text-sm ${migrationResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div>
              <span className="font-semibold">{migrationResult.message}</span>
              {migrationResult.scanned > 0 && (
                <span className="ml-2 text-xs opacity-80">
                  (Scanned: {migrationResult.scanned}, Migrated: {migrationResult.migrated}, Already URL: {migrationResult.alreadyUrls}, Failed: {migrationResult.failed})
                </span>
              )}
            </div>
            <button
              onClick={() => setMigrationResult(null)}
              className="p-1 rounded hover:bg-black/5"
              aria-label="Dismiss migration message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Outlet />
      </main>

      <footer className="bg-slate-800 text-slate-400 py-8 text-center mt-auto">
        <p>&copy; {new Date().getFullYear()} Dharanidhar University, Keonjhar. All rights reserved.</p>
      </footer>
    </div>
  );
}
