import React, { createContext, useContext, useState, useEffect } from 'react';
import { dataService } from '../lib/dataService';

interface SettingsContextType {
  isEditingDisabled: boolean;
  introVideoUrl: string;
  toggleEditProfile: () => void;
  updateIntroVideoUrl: (url: string) => Promise<void>;
}

const SettingsContext = createContext<SettingsContextType | null>(null);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isEditingDisabled, setIsEditingDisabled] = useState(false);
  const [introVideoUrl, setIntroVideoUrl] = useState('');

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const data = await dataService.getSettings();
        setIsEditingDisabled(Boolean(data.isEditingDisabled));
        setIntroVideoUrl(typeof data.introVideoUrl === 'string' ? data.introVideoUrl : '');
      } catch (error) {
        console.error("Error fetching settings:", error);
      }
    };
    fetchSettings();
  }, []);

  const toggleEditProfile = async () => {
    const newState = !isEditingDisabled;
    try {
      await dataService.updateSettings({ isEditingDisabled: newState });
      setIsEditingDisabled(newState);
    } catch (error) {
      console.error("Error updating settings:", error);
    }
  };

  const updateIntroVideoUrl = async (url: string) => {
    const trimmed = url.trim();
    await dataService.updateSettings({ introVideoUrl: trimmed });
    setIntroVideoUrl(trimmed);
  };

  return (
    <SettingsContext.Provider value={{ isEditingDisabled, introVideoUrl, toggleEditProfile, updateIntroVideoUrl }}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
};
