import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, Image as ImageIcon, Link2, Trash2, ChevronLeft, ChevronRight, X, Plus, Images, Crop } from 'lucide-react';
import { students as mockStudents } from '../data';
import { ClassGroup, dataService, getClassCoverUrls, StudentProfile } from '../lib/dataService';
import { uploadImageToCloudinary, isValidImageUrl } from '../lib/cloudinary';
import { DEVELOPER_EMAILS } from '../constants';
import ClassCoverSlideshow from '../components/ClassCoverSlideshow';
import ClassIntroVideo from '../components/ClassIntroVideo';
import CoverCropModal from '../components/CoverCropModal';

const MAX_COVER_PHOTOS = 20;
const COVER_ROTATION_INTERVAL_MS = 15000;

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
  const isDeveloper = DEVELOPER_EMAILS.includes(user?.email || '');
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classInfo, setClassInfo] = useState<ClassGroup | null>(null);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [showCoverManager, setShowCoverManager] = useState(false);
  const [showCoverUrlInput, setShowCoverUrlInput] = useState(false);
  const [coverUrlInput, setCoverUrlInput] = useState('');
  const [coverFeedback, setCoverFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeCoverIndex, setActiveCoverIndex] = useState(0);
  const [cropQueue, setCropQueue] = useState<Array<{ file: File; dataUrl: string }>>([]);
  const [cropQueueTotal, setCropQueueTotal] = useState(0);
  const [editingCoverIndex, setEditingCoverIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const coverUrls = getClassCoverUrls(classInfo);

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

  const saveCoverUrls = async (nextUrls: string[], successMessage?: string) => {
    if (!year) return;
    const deduped = Array.from(new Set(nextUrls.map((u) => u.trim()).filter(Boolean))).slice(0, MAX_COVER_PHOTOS);
    const updatedClass = await dataService.updateClass(year, {
      imageUrls: deduped,
      imageUrl: deduped[0] || '',
      year: parseInt(year),
      title: classInfo?.title || `Class of ${year}${year === '2024' ? '-27' : ''}`,
    });
    setClassInfo(updatedClass);
    if (deduped.length === 0) {
      setActiveCoverIndex(0);
    } else if (activeCoverIndex >= deduped.length) {
      setActiveCoverIndex(deduped.length - 1);
    }
    if (successMessage) {
      setCoverFeedback({ type: 'success', text: successMessage });
    }
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0 || !isDeveloper || !year) return;

    const remainingSlots = MAX_COVER_PHOTOS - coverUrls.length;
    if (remainingSlots <= 0) {
      setCoverFeedback({ type: 'error', text: `Maximum of ${MAX_COVER_PHOTOS} cover photos reached. Remove one before adding more.` });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const files: File[] = Array.from(fileList as ArrayLike<File>).slice(0, remainingSlots);
    setCoverFeedback(null);

    try {
      const loaded = await Promise.all(
        files.map(async (file) => ({
          file,
          dataUrl: await readFileAsDataUrl(file),
        }))
      );
      setCropQueue(loaded);
      setCropQueueTotal(loaded.length);
    } catch (error) {
      console.error("Failed reading cover photo:", error);
      setCoverFeedback({ type: 'error', text: "Could not read the selected image file." });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const advanceCropQueue = () => {
    setCropQueue((prev) => {
      const next = prev.slice(1);
      if (next.length === 0) {
        setCropQueueTotal(0);
      }
      return next;
    });
  };

  const uploadSingleCoverDataUrl = async (base64String: string) => {
    if (!isDeveloper || !year) return;
    setIsUploadingCover(true);
    setCoverFeedback(null);
    setUploadProgressText('Uploading...');
    try {
      const cloudinaryUrl = await uploadImageToCloudinary(
        base64String,
        `dd_university_chemistry/covers/${year}`
      );
      const nextUrls = [...coverUrls, cloudinaryUrl];
      await saveCoverUrls(nextUrls, 'Cover photo added.');
      setActiveCoverIndex(nextUrls.length - 1);
      advanceCropQueue();
    } catch (error: any) {
      console.error("Cover upload error:", error);
      setCoverFeedback({ type: 'error', text: error?.message || "Failed to upload cover image to Cloudinary." });
    } finally {
      setIsUploadingCover(false);
      setUploadProgressText('');
    }
  };

  const handleCropUseOriginal = async () => {
    const current = cropQueue[0];
    if (!current) return;
    try {
      const compressed = await compressImage(current.file, 1920, 0.85);
      await uploadSingleCoverDataUrl(compressed);
    } catch (error: any) {
      console.error("Cover compression error:", error);
      setCoverFeedback({ type: 'error', text: error?.message || "Failed to process cover image." });
    }
  };

  const handleCropApply = async (croppedDataUrl: string) => {
    await uploadSingleCoverDataUrl(croppedDataUrl);
  };

  const handleCropCancel = () => {
    if (isUploadingCover) return;
    advanceCropQueue();
  };

  const handleEditCoverSave = async (croppedDataUrl: string) => {
    if (editingCoverIndex === null || !isDeveloper || !year) return;
    setIsUploadingCover(true);
    setCoverFeedback(null);
    setUploadProgressText('Saving...');
    try {
      const cloudinaryUrl = await uploadImageToCloudinary(
        croppedDataUrl,
        `dd_university_chemistry/covers/${year}`
      );
      const nextUrls = [...coverUrls];
      nextUrls[editingCoverIndex] = cloudinaryUrl;
      await saveCoverUrls(nextUrls, 'Cover photo updated.');
      setActiveCoverIndex(editingCoverIndex);
      setEditingCoverIndex(null);
    } catch (error: any) {
      console.error('Cover edit save error:', error);
      setCoverFeedback({ type: 'error', text: error?.message || 'Failed to save edited cover photo.' });
    } finally {
      setIsUploadingCover(false);
      setUploadProgressText('');
    }
  };

  const handleCoverUrlSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDeveloper || !year) return;
    const trimmed = coverUrlInput.trim();
    if (!isValidImageUrl(trimmed)) {
      setCoverFeedback({ type: 'error', text: "Please enter a valid image URL starting with https:// or http://." });
      return;
    }
    if (coverUrls.includes(trimmed)) {
      setCoverFeedback({ type: 'error', text: "That cover photo URL is already added." });
      return;
    }
    if (coverUrls.length >= MAX_COVER_PHOTOS) {
      setCoverFeedback({ type: 'error', text: `Maximum of ${MAX_COVER_PHOTOS} cover photos reached.` });
      return;
    }

    setIsUploadingCover(true);
    setCoverFeedback(null);
    try {
      const nextUrls = [...coverUrls, trimmed];
      await saveCoverUrls(nextUrls, "Added cover photo URL.");
      setActiveCoverIndex(nextUrls.length - 1);
      setCoverUrlInput('');
      setShowCoverUrlInput(false);
    } catch (error: any) {
      console.error("Cover URL save error:", error);
      setCoverFeedback({ type: 'error', text: "Failed to save cover photo URL." });
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleRemoveCover = async (indexToRemove: number) => {
    if (!isDeveloper || !year || isUploadingCover) return;
    setIsUploadingCover(true);
    setCoverFeedback(null);
    try {
      const nextUrls = coverUrls.filter((_, idx) => idx !== indexToRemove);
      await saveCoverUrls(nextUrls, "Removed cover photo.");
    } catch (error: any) {
      console.error("Cover remove error:", error);
      setCoverFeedback({ type: 'error', text: "Failed to remove cover photo." });
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleMoveCover = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (!isDeveloper || !year || isUploadingCover || targetIndex < 0 || targetIndex >= coverUrls.length) return;
    setIsUploadingCover(true);
    setCoverFeedback(null);
    try {
      const nextUrls = [...coverUrls];
      const [moved] = nextUrls.splice(index, 1);
      nextUrls.splice(targetIndex, 0, moved);
      await saveCoverUrls(nextUrls);
      setActiveCoverIndex(targetIndex);
    } catch (error: any) {
      console.error("Cover reorder error:", error);
      setCoverFeedback({ type: 'error', text: "Failed to reorder cover photos." });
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
      {coverUrls.length > 0 && (
        <div className="w-fit min-w-[260px] max-w-full mx-auto rounded-3xl overflow-hidden mb-6 relative group shadow-sm bg-slate-900">
          <ClassCoverSlideshow
            images={coverUrls}
            alt={`Class of ${year}${year === '2024' ? '-27' : ''}`}
            intervalMs={COVER_ROTATION_INTERVAL_MS}
            autoSize
            showControls
            activeIndex={activeCoverIndex}
            onActiveIndexChange={setActiveCoverIndex}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent pointer-events-none"></div>
          </ClassCoverSlideshow>

          {isDeveloper && (
            <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => setShowCoverManager((prev) => !prev)}
                disabled={isUploadingCover}
                className="bg-white/90 hover:bg-white text-slate-800 px-3 py-2 rounded-lg font-medium text-sm flex items-center shadow-sm transition-colors"
              >
                <Images className="w-4 h-4 mr-1.5" />
                Manage ({coverUrls.length})
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingCover}
                className="bg-white/90 hover:bg-white text-slate-800 px-3.5 py-2 rounded-lg font-medium text-sm flex items-center shadow-sm transition-colors"
              >
                <Plus className="w-4 h-4 mr-1.5" />
                {isUploadingCover ? (uploadProgressText || 'Uploading...') : 'Add Covers'}
              </button>
            </div>
          )}
        </div>
      )}

      {coverFeedback && (
        <div
          className={`mb-6 px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            coverFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{coverFeedback.text}</span>
          <button
            type="button"
            onClick={() => setCoverFeedback(null)}
            className="p-1 rounded hover:bg-black/5"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showCoverManager && isDeveloper && (
        <div className="mb-8 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Class Cover Photos ({coverUrls.length}/{MAX_COVER_PHOTOS})</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Rotates automatically every 15 seconds when more than 1 photo is added.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCoverUrlInput((prev) => !prev)}
                disabled={isUploadingCover}
                className="flex items-center text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 mr-1.5" />
                Add URL
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingCover}
                className="flex items-center text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 px-3 py-2 rounded-lg transition-colors disabled:opacity-60"
              >
                <ImageIcon className="w-3.5 h-3.5 mr-1.5" />
                {isUploadingCover ? (uploadProgressText || 'Uploading...') : 'Upload Photos'}
              </button>
              <button
                type="button"
                onClick={() => setShowCoverManager(false)}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Close cover manager"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {coverUrls.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
              No cover photos yet. Upload one or more photos or paste a Cloudinary URL.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {coverUrls.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className={`relative rounded-xl overflow-hidden border-2 transition-all bg-slate-100 ${
                    idx === activeCoverIndex ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveCoverIndex(idx)}
                    className="block w-full aspect-video overflow-hidden"
                    title={`Preview cover ${idx + 1}`}
                  >
                    <img
                      src={url}
                      alt={`Cover ${idx + 1}`}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                  <span className="absolute top-1.5 left-1.5 bg-black/60 text-white text-[11px] font-semibold px-1.5 py-0.5 rounded">
                    {idx + 1}
                  </span>
                  <div className="flex items-center justify-between px-1.5 py-1 bg-white border-t border-slate-100">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleMoveCover(idx, -1)}
                        disabled={idx === 0 || isUploadingCover}
                        className="p-1 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                        aria-label={`Move cover ${idx + 1} left`}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveCover(idx, 1)}
                        disabled={idx === coverUrls.length - 1 || isUploadingCover}
                        className="p-1 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30"
                        aria-label={`Move cover ${idx + 1} right`}
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCoverFeedback(null);
                          setEditingCoverIndex(idx);
                        }}
                        disabled={isUploadingCover}
                        className="p-1 text-indigo-600 hover:bg-indigo-50 rounded disabled:opacity-30"
                        title={`Edit / crop cover ${idx + 1}`}
                        aria-label={`Edit cover ${idx + 1}`}
                      >
                        <Crop className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCover(idx)}
                        disabled={isUploadingCover}
                        className="p-1 text-red-500 hover:bg-red-50 rounded disabled:opacity-30"
                        aria-label={`Remove cover ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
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
        
        {isDeveloper && (
          <div className="flex items-center gap-2">
            <input 
              type="file" 
              accept="image/*"
              multiple
              className="hidden" 
              ref={fileInputRef}
              onChange={handleCoverUpload}
            />
            {coverUrls.length === 0 && (
              <>
                <button 
                  type="button"
                  onClick={() => setShowCoverUrlInput(!showCoverUrlInput)}
                  disabled={isUploadingCover}
                  className="flex items-center text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors"
                >
                  <Link2 className="w-4 h-4 mr-1.5" />
                  Cover URL
                </button>
                <button 
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingCover}
                  className="flex items-center text-sm font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-4 py-2 rounded-lg transition-colors"
                >
                  <ImageIcon className="w-4 h-4 mr-2" />
                  {isUploadingCover ? (uploadProgressText || 'Uploading...') : 'Add Cover Photos'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {showCoverUrlInput && isDeveloper && (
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
              {isUploadingCover ? 'Saving...' : 'Add Cover URL'}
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

      {year === '2024' && <ClassIntroVideo />}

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
                  {student.nickname?.trim() && (
                    <div
                      className="absolute top-[18px] -left-[38px] w-[132px] -rotate-45 bg-indigo-600/95 text-white text-[10px] font-bold tracking-wide text-center py-0.5 px-6 shadow-md pointer-events-none z-10 truncate"
                      title={student.nickname.trim()}
                    >
                      {student.nickname.trim()}
                    </div>
                  )}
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

      {cropQueue.length > 0 && isDeveloper && (
        <CoverCropModal
          imageSrc={cropQueue[0].dataUrl}
          currentIndex={Math.max(0, cropQueueTotal - cropQueue.length)}
          totalCount={cropQueueTotal}
          isUploading={isUploadingCover}
          errorMessage={coverFeedback?.type === 'error' ? coverFeedback.text : null}
          onCancel={handleCropCancel}
          onUseOriginal={handleCropUseOriginal}
          onApply={handleCropApply}
        />
      )}

      {editingCoverIndex !== null && coverUrls[editingCoverIndex] && isDeveloper && (
        <CoverCropModal
          mode="edit"
          imageSrc={coverUrls[editingCoverIndex]}
          currentIndex={editingCoverIndex}
          totalCount={1}
          isUploading={isUploadingCover}
          errorMessage={coverFeedback?.type === 'error' ? coverFeedback.text : null}
          onCancel={() => {
            if (!isUploadingCover) {
              setEditingCoverIndex(null);
              setCoverFeedback(null);
            }
          }}
          onApply={handleEditCoverSave}
        />
      )}
    </div>
  );
}
