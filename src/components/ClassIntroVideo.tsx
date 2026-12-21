import React, { useRef, useState } from 'react';
import { Video, Upload, Link2, Trash2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import { DEVELOPER_EMAILS } from '../constants';
import { isValidVideoUrl, uploadVideoToCloudinary } from '../lib/cloudinary';

export default function ClassIntroVideo() {
  const { user } = useAuth();
  const { introVideoUrl, updateIntroVideoUrl } = useSettings();
  const isDeveloper = DEVELOPER_EMAILS.includes(user?.email || '');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!introVideoUrl && !isDeveloper) {
    return null;
  }

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isDeveloper) return;

    setIsUploading(true);
    setUploadProgress(0);
    setFeedback(null);
    setConfirmRemove(false);

    try {
      const videoUrl = await uploadVideoToCloudinary(
        file,
        'dd_university_chemistry/intro',
        (percent) => setUploadProgress(percent)
      );
      await updateIntroVideoUrl(videoUrl);
      setFeedback({ type: 'success', text: 'Class intro video saved.' });
      setShowUrlInput(false);
    } catch (err: any) {
      console.error('Intro video upload error:', err);
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to upload class intro video to Cloudinary.',
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSaveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDeveloper) return;

    const trimmed = urlInput.trim();
    if (!isValidVideoUrl(trimmed)) {
      setFeedback({ type: 'error', text: 'Please enter a valid video URL starting with https:// or http://.' });
      return;
    }

    setIsUploading(true);
    setFeedback(null);
    setConfirmRemove(false);

    try {
      await updateIntroVideoUrl(trimmed);
      setUrlInput('');
      setShowUrlInput(false);
      setFeedback({ type: 'success', text: 'Class intro video URL saved.' });
    } catch (err: any) {
      console.error('Intro video URL save error:', err);
      setFeedback({ type: 'error', text: 'Failed to save class intro video URL.' });
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!isDeveloper) return;
    setIsUploading(true);
    setFeedback(null);
    try {
      await updateIntroVideoUrl('');
      setConfirmRemove(false);
      setFeedback({ type: 'success', text: 'Class intro video removed.' });
    } catch (err: any) {
      console.error('Intro video remove error:', err);
      setFeedback({ type: 'error', text: 'Failed to remove class intro video.' });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <section className="mb-12">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Video className="w-5 h-5 text-indigo-600" />
          <h2 className="font-display text-2xl font-bold text-slate-800">Class Intro</h2>
        </div>

        {isDeveloper && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              accept="video/*"
              className="hidden"
              ref={fileInputRef}
              onChange={handleVideoFileChange}
            />
            <button
              type="button"
              onClick={() => {
                setShowUrlInput((prev) => !prev);
                setConfirmRemove(false);
              }}
              disabled={isUploading}
              className="flex items-center text-sm font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors disabled:opacity-60"
            >
              <Link2 className="w-4 h-4 mr-1.5" />
              {introVideoUrl ? 'Change URL' : 'Paste Video URL'}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex items-center text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 px-3.5 py-2 rounded-lg transition-colors disabled:opacity-60"
            >
              <Upload className="w-4 h-4 mr-1.5" />
              {isUploading
                ? uploadProgress > 0
                  ? `Uploading ${uploadProgress}%`
                  : 'Saving...'
                : introVideoUrl
                ? 'Replace Video'
                : 'Upload Video'}
            </button>
            {introVideoUrl && !confirmRemove && (
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                disabled={isUploading}
                className="flex items-center text-sm font-medium bg-red-50 text-red-700 hover:bg-red-100 px-3 py-2 rounded-lg transition-colors disabled:opacity-60"
                title="Remove class intro video"
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                Remove
              </button>
            )}
            {introVideoUrl && confirmRemove && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRemove}
                  disabled={isUploading}
                  className="text-xs font-semibold bg-red-600 text-white hover:bg-red-700 px-3 py-2 rounded-lg transition-colors"
                >
                  Confirm Remove
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRemove(false)}
                  disabled={isUploading}
                  className="text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 px-2.5 py-2 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {isUploading && uploadProgress > 0 && (
        <div className="mb-4 bg-white border border-slate-200 rounded-xl p-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 mb-1.5">
            <span>Uploading intro video to Cloudinary...</span>
            <span className="tabular-nums">{uploadProgress}%</span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-200"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`mb-4 px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5"
            aria-label="Dismiss video message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showUrlInput && isDeveloper && (
        <form
          onSubmit={handleSaveUrl}
          className="mb-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row gap-3"
        >
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://res.cloudinary.com/.../video/upload/..."
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            required
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isUploading}
              className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              {isUploading ? 'Saving...' : 'Save Video URL'}
            </button>
            <button
              type="button"
              onClick={() => setShowUrlInput(false)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium px-3 py-2 rounded-lg transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {introVideoUrl ? (
        <div className="w-fit max-w-full mx-auto rounded-2xl overflow-hidden bg-slate-950 shadow-md border border-slate-200">
          <video
            key={introVideoUrl}
            src={introVideoUrl}
            controls
            playsInline
            preload="metadata"
            className="block w-auto h-auto max-w-full max-h-[75vh]"
          />
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-8 text-center">
          <p className="text-sm font-medium text-slate-700">No class intro video added yet.</p>
          <p className="text-xs text-slate-500 mt-1">
            Upload a single intro video (up to 100 MB, MP4/WebM/MOV) or paste a Cloudinary video URL.
          </p>
        </div>
      )}
    </section>
  );
}
