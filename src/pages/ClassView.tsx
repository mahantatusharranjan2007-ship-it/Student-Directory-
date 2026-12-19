import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, Image as ImageIcon, Link2 } from 'lucide-react';
import { students as mockStudents } from '../data';
import { dataService, StudentProfile } from '../lib/dataService';
import { uploadImageToCloudinary, isValidImageUrl } from '../lib/cloudinary';

const compressImage = (file: File, maxWidth: number = 1920, quality: number = 0.8): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = (error) => reject(error);
    };
    reader.onerror = (error) => reject(error);
  });
};

export default function ClassView() {
  const { year } = useParams<{ year: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classInfo, setClassInfo] = useState<any>(null);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [showCoverUrlInput, setShowCoverUrlInput] = useState(false);
  const [coverUrlInput, setCoverUrlInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!year) return;
    const yearNum = parseInt(year);

    // Fetch class info
    const fetchClassInfo = async () => {
      try {
        const data = await dataService.getClassByYear(year);
        setClassInfo(data);
      } catch (err) {
        console.error("Error fetching class info:", err);
      }
    };
    fetchClassInfo();

    const fetchStudents = async () => {
      try {
        const loadedStudents = await dataService.getProfiles(yearNum);

        // Merge with mock data for demonstration if empty or missing
        const mockClassStudents = mockStudents.filter(s => s.graduationYear === yearNum);
        
        const mergedStudents = [...loadedStudents];
        mockClassStudents.forEach(mockStudent => {
          if (!mergedStudents.find(s => s.id === mockStudent.id)) {
            mergedStudents.push({
              ...mockStudent,
              ownerUid: 'mock'
            });
          }
        });

        mergedStudents.sort((a, b) => a.id - b.id);
        setStudents(mergedStudents);
        setLoading(false);
        setError(null);
      } catch (err: any) {
        console.warn("Using local student data fallback:", err);
        const mockClassStudents = mockStudents
          .filter(s => s.graduationYear === yearNum)
          .map(mockStudent => ({
            ...mockStudent,
            ownerUid: 'mock'
          }));
        mockClassStudents.sort((a, b) => a.id - b.id);
        setStudents(mockClassStudents);
        setLoading(false);
        setError(null);
      }
    };
    fetchStudents();
  }, [year]);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && user && year) {
      setIsUploadingCover(true);
      try {
        const base64String = await compressImage(file, 1920, 0.85);
        const cloudinaryUrl = await uploadImageToCloudinary(
          base64String,
          `dd_university_chemistry/covers/${year}`
        );
        const updatedClass = await dataService.updateClass(year, {
          imageUrl: cloudinaryUrl,
          year: parseInt(year),
          title: `Class of ${year}${year === '2024' ? '-27' : ''}`
        });
        setClassInfo(updatedClass);
      } catch (error: any) {
        console.error("Cover upload error:", error);
        alert(error?.message || "Failed to upload cover image to Cloudinary.");
      } finally {
        setIsUploadingCover(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    }
  };

  const handleCoverUrlSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !year) return;
    if (!isValidImageUrl(coverUrlInput)) {
      alert("Please enter a valid Cloudinary image URL (https://...).");
      return;
    }
    setIsUploadingCover(true);
    try {
      const updatedClass = await dataService.updateClass(year, {
        imageUrl: coverUrlInput.trim(),
        year: parseInt(year),
        title: `Class of ${year}${year === '2024' ? '-27' : ''}`
      });
      setClassInfo(updatedClass);
      setCoverUrlInput('');
      setShowCoverUrlInput(false);
    } catch (error: any) {
      console.error("Cover URL save error:", error);
      alert("Failed to save cover photo URL.");
    } finally {
      setIsUploadingCover(false);
    }
  };

  if (loading) {
    return <div className="text-center py-20 text-slate-500">Loading directory...</div>;
  }

  if (error) {
    return (
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center mb-8">
          <button 
            onClick={() => navigate('/')} 
            className="mr-4 p-2 hover:bg-slate-200 rounded-full transition-colors"
            aria-label="Back to Classes"
          >
            <ArrowLeft className="w-6 h-6 text-slate-600" />
          </button>
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight sm:text-4xl">
              Class of {year}{year === '2024' ? '-27' : ''}
            </h1>
          </div>
        </div>
        <div className="text-center py-20 bg-white rounded-2xl border border-red-100 shadow-sm">
          <h2 className="text-xl font-semibold text-red-600 mb-2">Access Denied</h2>
          <p className="text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto">
      {classInfo?.imageUrl && (
        <div className="w-full h-64 md:h-80 rounded-3xl overflow-hidden mb-8 relative group">
          <img src={classInfo.imageUrl} alt={`Class of ${year}${year === '2024' ? '-27' : ''}`} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors"></div>
          {user && (
            <div className="absolute bottom-4 right-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
              <button 
                onClick={() => setShowCoverUrlInput(!showCoverUrlInput)}
                disabled={isUploadingCover}
                className="bg-white/90 hover:bg-white text-slate-800 px-3 py-2 rounded-lg font-medium text-sm flex items-center shadow-sm transition-colors"
              >
                <Link2 className="w-4 h-4 mr-1.5" />
                Paste URL
              </button>
              <button 
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingCover}
                className="bg-white/90 hover:bg-white text-slate-800 px-4 py-2 rounded-lg font-medium text-sm flex items-center shadow-sm transition-colors"
              >
                <ImageIcon className="w-4 h-4 mr-2" />
                {isUploadingCover ? 'Uploading...' : 'Change Cover'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center">
          <button 
            onClick={() => navigate('/')} 
            className="mr-4 p-2 hover:bg-slate-200 rounded-full transition-colors"
            aria-label="Back to Classes"
          >
            <ArrowLeft className="w-6 h-6 text-slate-600" />
          </button>
          <div>
            <h1 className="font-display text-3xl font-extrabold text-slate-900 tracking-tight sm:text-4xl">
              Class of {year}{year === '2024' ? '-27' : ''}
            </h1>
            <p className="font-sans text-lg text-slate-600 mt-1">
              Student Directory
            </p>
          </div>
        </div>
        
        {user && (
          <div className="flex items-center gap-2">
            <input 
              type="file" 
              accept="image/*" 
              className="hidden" 
              ref={fileInputRef}
              onChange={handleCoverUpload}
            />
            {!classInfo?.imageUrl && (
              <>
                <button 
                  onClick={() => setShowCoverUrlInput(!showCoverUrlInput)}
                  disabled={isUploadingCover}
                  className="flex items-center text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors"
                >
                  <Link2 className="w-4 h-4 mr-1.5" />
                  Cover URL
                </button>
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingCover}
                  className="flex items-center text-sm font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-4 py-2 rounded-lg transition-colors"
                >
                  <ImageIcon className="w-4 h-4 mr-2" />
                  {isUploadingCover ? 'Uploading...' : 'Add Cover Photo'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {showCoverUrlInput && user && (
        <form onSubmit={handleCoverUrlSave} className="mb-8 bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row gap-3">
          <input
            type="url"
            value={coverUrlInput}
            onChange={(e) => setCoverUrlInput(e.target.value)}
            placeholder="https://res.cloudinary.com/..."
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            required
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isUploadingCover}
              className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              {isUploadingCover ? 'Saving...' : 'Save Cover URL'}
            </button>
            <button
              type="button"
              onClick={() => setShowCoverUrlInput(false)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium px-3 py-2 rounded-lg transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {students.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-2xl border border-slate-200 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-700 mb-2">No students found for this class yet.</h2>
          <p className="text-slate-500">Be the first to create a profile!</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
          {students.map((student, index) => (
            <motion.div
              key={student.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: index * 0.02 }}
            >
              <Link to={`/student/${student.id}`} className="group block bg-white rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 overflow-hidden border border-slate-100">
                <div className="relative aspect-square overflow-hidden bg-slate-200">
                  <img
                    src={student.imageUrl || `https://picsum.photos/seed/${student.username}/400/400`}
                    alt={student.name}
                    className="object-cover w-full h-full transition-transform duration-500 group-hover:scale-105"
                    referrerPolicy="no-referrer"
                  />
                  {student.tc && (
                    <div className="absolute top-2 right-2 w-3 h-3 bg-red-500 rounded-full border-2 border-white shadow-sm" />
                  )}
                </div>
                <div className="p-4 text-center">
                  <h3 className="font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">
                    {student.name}
                  </h3>
                  <p className="text-xs font-mono text-slate-500 mt-1 truncate">{student.rollNumber}</p>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
