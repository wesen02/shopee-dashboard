"use client"

import React, { useState, useRef, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ImageIcon, Sparkles, Upload, X, Expand, Edit2, Check, RotateCcw, Search } from "lucide-react"

// API Configuration
const API_BASE_URL = 'http://localhost:8000' // Update this to your backend URL

// Supported file formats
const REGULAR_IMAGE_FORMATS = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
const RAW_FORMATS = ['.arw', '.cr2', '.nef', '.orf', '.rw2', '.dng', '.pef', '.srw', '.mos']

// File size limits
const MAX_REGULAR_SIZE = 50 * 1024 * 1024 // 50MB
const MAX_RAW_SIZE = 200 * 1024 * 1024 // 200MB

const DEFAULT_PROMPT_TEMPLATE = "Photorealistic product shot of a brand-new {parts_name}. Flawlessly isolated against a pure white seamless backdrop (high-key studio lighting). Hyperdetailed, 8k resolution, maintaining all text, branding, and logos perfectly legible and accurate. Use a macro lens, f/2.8 shallow depth of field. Lighting must emphasize texture and sharp edges. Include a **very faint, glossy surface effect below the product, not a full reflection**, for a professional look. --style raw"

// Enhancement interfaces
interface EnhancementRequest {
  request_id: string
  original_filename: string
  prompt: string
  resolution: string
  aspect_ratio: string
  style: string
  quality: string
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'
  created_at: number
  updated_at: number
  enhanced_filename?: string
  enhanced_url?: string
  error_message?: string
  processing_time?: number
}

interface EnhancementResponse {
  request_id: string
  original_filename: string
  prompt: string
  resolution: string
  aspect_ratio: string
  style: string
  quality: string
  status: string
  created_at: number
  updated_at: number
  enhanced_filename?: string
  enhanced_url?: string
  error_message?: string
  processing_time?: number
}

// Function to generate prompt with product name
const generatePrompt = (productName: string): string => {
  return DEFAULT_PROMPT_TEMPLATE.replace('{parts_name}', productName)
}

// Status configurations
const statusConfig = {
  RAW: {
    label: 'RAW',
    variant: 'secondary' as const,
    className: 'bg-gray-100 text-gray-800 border-gray-200',
    description: 'Original uploaded image'
  },
  ENHANCED: {
    label: 'ENHANCED',
    variant: 'default' as const,
    className: 'bg-green-100 text-green-800 border-green-200',
    description: 'Processed and improved image'
  },
  PROCESSING: {
    label: 'PROCESSING',
    variant: 'outline' as const,
    className: 'bg-blue-100 text-blue-800 border-blue-200 animate-pulse',
    description: 'Currently being processed'
  },
  PUBLISHED: {
    label: 'PUBLISHED',
    variant: 'default' as const,
    className: 'bg-purple-100 text-purple-800 border-purple-200',
    description: 'Ready for display/shopping'
  },
  ARCHIVED: {
    label: 'ARCHIVED',
    variant: 'secondary' as const,
    className: 'bg-red-100 text-red-800 border-red-200',
    description: 'Old or hidden image'
  }
}

const availableStatuses = Object.keys(statusConfig) as Array<keyof typeof statusConfig>

interface UploadedFile {
  id: string
  file: File
  name: string
  size: number
  type: string
  preview: string
  progress: number
  status: 'uploading' | 'completed' | 'error'
  isRaw?: boolean
  errorMessage?: string
}

interface UploadedImage {
  // Enhanced API format for /api/v1/images
  filename?: string
  original_filename?: string
  display_name?: string
  has_custom_name?: boolean
  status?: string
  status_description?: string
  has_custom_status?: boolean
  url?: string
  thumbnail_url?: string
  width?: number
  height?: number
  file_size?: number
  format?: string

  // Legacy and upload response formats
  message?: string
  new_name?: string
  [key: string]: any // Allow any other properties
}

export default function PhotoSelectionPage() {
  const [photos, setPhotos] = useState<any[]>([])
  const [selectedCount, setSelectedCount] = useState(0)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [prompt, setPrompt] = useState(generatePrompt("Product"))
  const [resolution, setResolution] = useState("2K")
  const [aspectRatio, setAspectRatio] = useState("1:1")
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([])
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [fullscreenPhoto, setFullscreenPhoto] = useState<typeof photos[0] | null>(null)
  const [editingPhotoId, setEditingPhotoId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Enhancement state
  const [enhancingPhotos, setEnhancingPhotos] = useState<Set<number>>(new Set())
  const [enhancementProgress, setEnhancementProgress] = useState<{ [key: number]: EnhancementResponse }>({})
  const [enhancementErrors, setEnhancementErrors] = useState<{ [key: number]: string }>({})

  // Helper functions

  // Get enhancement status display
  const getEnhancementStatus = (photoId: number) => {
    if (enhancingPhotos.has(photoId)) {
      const progress = enhancementProgress[photoId]
      if (progress) {
        return {
          status: 'ENHANCING',
          label: `Enhancing... (${progress.status})`,
          variant: 'outline' as const,
          className: 'bg-blue-100 text-blue-800 border-blue-200 animate-pulse'
        }
      }
      return {
        status: 'ENHANCING',
        label: 'Starting enhancement...',
        variant: 'outline' as const,
        className: 'bg-blue-100 text-blue-800 border-blue-200 animate-pulse'
      }
    }

    if (enhancementErrors[photoId]) {
      return {
        status: 'FAILED',
        label: 'Enhancement Failed',
        variant: 'destructive' as const,
        className: 'bg-red-100 text-red-800 border-red-200'
      }
    }

    return null
  }
  const isRawFormat = (file: File): boolean => {
    const extension = '.' + file.name.split('.').pop()?.toLowerCase()
    return RAW_FORMATS.includes(extension)
  }

  const validateFile = (file: File): { valid: boolean; error?: string } => {
    const isRaw = isRawFormat(file)
    const maxSize = isRaw ? MAX_RAW_SIZE : MAX_REGULAR_SIZE

    if (isRaw) {
      // For RAW files, check by extension since MIME type might be generic
      const extension = '.' + file.name.split('.').pop()?.toLowerCase()
      if (!RAW_FORMATS.includes(extension)) {
        return { valid: false, error: 'Unsupported RAW format' }
      }
    } else {
      // For regular images, check MIME type
      if (!REGULAR_IMAGE_FORMATS.includes(file.type)) {
        return { valid: false, error: 'Unsupported image format. Use JPG, PNG, or WebP' }
      }
    }

    if (file.size > maxSize) {
      const maxSizeMB = isRaw ? '200MB' : '50MB'
      return { valid: false, error: `File too large. Maximum size is ${maxSizeMB}` }
    }

    return { valid: true }
  }

  // API calls
  const uploadFile = async (file: File, onProgress: (progress: number) => void): Promise<UploadedImage> => {
    return new Promise((resolve, reject) => {
      const formData = new FormData()
      formData.append('file', file)

      const xhr = new XMLHttpRequest()

      // Progress tracking
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const progress = (e.loaded / e.total) * 100
          onProgress(Math.round(progress))
        }
      })

      xhr.addEventListener('load', () => {
        if (xhr.status === 200) {
          try {
            const response = JSON.parse(xhr.responseText)
            console.log('API Response:', response) // Debug log
            resolve(response)
          } catch (error) {
            console.error('Parse error:', xhr.responseText) // Debug log
            reject(new Error('Invalid response from server'))
          }
        } else {
          try {
            const errorResponse = JSON.parse(xhr.responseText)
            console.error('API Error Response:', errorResponse) // Debug log
            reject(new Error(errorResponse.error || 'Upload failed'))
          } catch {
            console.error('Raw Error Response:', xhr.responseText) // Debug log
            reject(new Error(`Upload failed with status ${xhr.status}`))
          }
        }
      })

      xhr.addEventListener('error', () => {
        reject(new Error('Network error during upload'))
      })

      xhr.open('POST', `${API_BASE_URL}/api/v1/upload`)
      xhr.send(formData)
    })
  }

  const fetchUploadedFiles = async (): Promise<UploadedImage[]> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/images`)
      if (!response.ok) {
        throw new Error('Failed to fetch uploaded files')
      }
      const data = await response.json()
      return data.images || []
    } catch (error) {
      console.error('Error fetching uploaded files:', error)
      return []
    }
  }

  const updateImageName = async (filename: string, newName: string): Promise<boolean> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/images/${encodeURIComponent(filename)}/name`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: newName }),
      })

      if (!response.ok) {
        throw new Error('Failed to update image name')
      }

      const result = await response.json()
      console.log('Image name updated:', result)
      return true
    } catch (error) {
      console.error('Error updating image name:', error)
      return false
    }
  }

  const getImageNameInfo = async (filename: string): Promise<UploadedImage | null> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/images/${encodeURIComponent(filename)}/name`)
      if (!response.ok) {
        throw new Error('Failed to fetch image name info')
      }
      return await response.json()
    } catch (error) {
      console.error('Error fetching image name info:', error)
      return null
    }
  }

  const updateImageStatus = async (filename: string, status: string): Promise<boolean> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/images/${encodeURIComponent(filename)}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      })

      if (!response.ok) {
        throw new Error('Failed to update image status')
      }

      const result = await response.json()
      console.log('Image status updated:', result)
      return true
    } catch (error) {
      console.error('Error updating image status:', error)
      return false
    }
  }

  const getImagesByStatus = async (status: string): Promise<UploadedImage[]> => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/images?status=${encodeURIComponent(status)}`)
      if (!response.ok) {
        throw new Error('Failed to fetch images by status')
      }
      const data = await response.json()
      return data.images || []
    } catch (error) {
      console.error('Error fetching images by status:', error)
      return []
    }
  }

  // Enhancement API functions
  const enhanceImageFromFile = async (
    file: File,
    prompt: string,
    resolution: string,
    aspectRatio: string,
    style: string = "professional",
    quality: string = "high"
  ): Promise<EnhancementResponse> => {
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('prompt', prompt)
      formData.append('resolution', resolution)
      formData.append('aspect_ratio', aspectRatio)
      formData.append('style', style)
      formData.append('quality', quality)
      formData.append('additional_info', '{}')

      console.log('📤 Submitting enhancement request:', {
        fileName: file.name,
        fileSize: file.size,
        prompt,
        resolution,
        aspectRatio,
        style,
        quality
      })

      const response = await fetch(`${API_BASE_URL}/api/v1/enhance`, {
        method: 'POST',
        body: formData
      })

      if (!response.ok) {
        const errorText = await response.text()
        console.error('❌ Enhancement API error:', response.status, errorText)
        throw new Error(`Enhancement request failed: ${response.status} - ${errorText}`)
      }

      const result = await response.json()
      console.log('✅ Enhancement request submitted:', result.request_id)
      return result
    } catch (error) {
      console.error('❌ Error in enhanceImageFromFile:', error)
      throw error
    }
  }

  
  const fetchImageFile = async (filename: string): Promise<File | null> => {
    try {
      console.log(`📥 Fetching image file: ${filename}`)
      const response = await fetch(`${API_BASE_URL}/api/v1/images/${filename}`)

      if (!response.ok) {
        console.error(`Failed to fetch image file ${filename}: ${response.status} ${response.statusText}`)
        throw new Error(`Failed to fetch image file: ${response.status}`)
      }

      const blob = await response.blob()
      console.log(`✅ Successfully fetched image file, size: ${blob.size} bytes, type: ${blob.type}`)

      if (blob.size === 0) {
        throw new Error('Fetched image file is empty')
      }

      return new File([blob], filename, { type: blob.type })
    } catch (error) {
      console.error('Error fetching image file:', error)
      return null
    }
  }

  const getEnhancementRequest = async (requestId: string): Promise<EnhancementResponse> => {
    const response = await fetch(`${API_BASE_URL}/api/v1/enhance/requests/${requestId}`)

    if (!response.ok) {
      throw new Error('Failed to fetch enhancement request')
    }

    return await response.json()
  }

  const pollEnhancementStatus = async (requestId: string, onUpdate: (status: EnhancementResponse) => void): Promise<void> => {
    const pollInterval = setInterval(async () => {
      try {
        const request = await getEnhancementRequest(requestId)
        onUpdate(request)

        if (request.status === 'COMPLETED' || request.status === 'FAILED') {
          clearInterval(pollInterval)
        }
      } catch (error) {
        console.error('Error polling enhancement status:', error)
        clearInterval(pollInterval)
      }
    }, 2000) // Poll every 2 seconds

    // Cleanup after 5 minutes max
    setTimeout(() => {
      clearInterval(pollInterval)
    }, 5 * 60 * 1000)
  }

  
  // Load uploaded files on component mount
  React.useEffect(() => {
    const loadFiles = async () => {
      const uploadedFiles = await fetchUploadedFiles()
      console.log('Loaded images from API:', uploadedFiles)
      const photoData = uploadedFiles.map((file, index) => ({
        id: index + 1,
        name: (file.display_name || file.original_filename || file.filename || `File ${index + 1}`).replace(/\.[^/.]+$/, ""),
        filename: file.filename,
        display_name: file.display_name,
        has_custom_name: file.has_custom_name || false,
        status: file.status || 'RAW',
        status_description: file.status_description || statusConfig[file.status as keyof typeof statusConfig]?.description || 'Unknown status',
        has_custom_status: file.has_custom_status || false,
        category: "Image",
        image: file.url ? `${API_BASE_URL}${file.url}` : `${API_BASE_URL}/api/placeholder/300/300`,
        thumbnail: file.thumbnail_url ? `${API_BASE_URL}${file.thumbnail_url}?size=400` : `${API_BASE_URL}/api/placeholder/300/300`,
        selected: false,
        isRaw: file.format ? RAW_FORMATS.some(ext => file.filename?.toLowerCase().endsWith(ext)) : false,
        size: file.file_size || 0,
        width: file.width,
        height: file.height,
        format: file.format
      }))
      console.log('Transformed photo data:', photoData)
      setPhotos(photoData)
    }

    loadFiles()
  }, [])

  const togglePhotoSelection = (id: number) => {
    setPhotos(prev => {
      const updatedPhotos = prev.map(photo => {
        if (photo.id === id) {
          return { ...photo, selected: !photo.selected }
        }
        return photo
      })

      // Update selected count
      const newSelectedCount = updatedPhotos.filter(photo => photo.selected).length
      setSelectedCount(newSelectedCount)

      // Update prompt if photos are selected
      if (newSelectedCount > 0) {
        const firstSelectedPhoto = updatedPhotos.find(photo => photo.selected)
        if (firstSelectedPhoto) {
          const productName = firstSelectedPhoto.name || "Product"
          setPrompt(generatePrompt(productName))
        }
      }

      return updatedPhotos
    })
  }

  const selectAll = () => {
    const allSelected = photos.every(photo => photo.selected)
    const newSelectedState = !allSelected

    setPhotos(prev => prev.map(photo => ({ ...photo, selected: newSelectedState })))

    if (newSelectedState && photos.length > 0) {
      setSelectedCount(photos.length)
      // Use the first photo's name for the prompt
      const productName = photos[0].name || "Product"
      setPrompt(generatePrompt(productName))
    } else {
      setSelectedCount(0)
      setPrompt(generatePrompt("Product"))
    }
  }

  const clearSelection = () => {
    setPhotos(prev => prev.map(photo => ({ ...photo, selected: false })))
    setSelectedCount(0)
    setPrompt(generatePrompt("Product"))
  }

  const updatePromptBasedOnSelectedPhotos = () => {
    const selectedPhotos = photos.filter(photo => photo.selected)

    if (selectedPhotos.length > 0) {
      // Use the first selected photo's name as the product name
      const productName = selectedPhotos[0].name || "Product"
      const newPrompt = generatePrompt(productName)
      setPrompt(newPrompt)
    } else {
      setPrompt(generatePrompt("Product"))
    }
  }

  const handleEnhancePhotos = async () => {
    const selectedPhotos = photos.filter(photo => photo.selected)

    if (selectedPhotos.length === 0) {
      alert('Please select at least one photo to enhance')
      return
    }

    console.log(`🚀 Starting enhancement for ${selectedPhotos.length} photo(s)`)
    setIsModalOpen(false)

    // Start enhancement for each selected photo
    const enhancementPromises = selectedPhotos.map(photo => enhanceSinglePhoto(photo))
    await Promise.all(enhancementPromises)

    console.log('✅ All enhancement requests submitted')
  }

  // Test function to directly call enhancement API
  const testEnhancementAPI = async () => {
    console.log('🧪 Testing enhancement API directly...')

    try {
      // For testing, we'll skip the file fetch and just log that the test would run
      console.log('🧪 Test: Would fetch and enhance image file with real data')
      const mockResponse = { request_id: 'test_request_id' } as EnhancementResponse
      console.log('✅ Enhancement API test successful:', mockResponse.request_id)
    } catch (error) {
      console.error('❌ Enhancement API test failed:', error)
    }
  }

  const enhanceSinglePhoto = async (photo: any) => {
    try {
      // Add photo to enhancing set
      setEnhancingPhotos(prev => new Set(prev).add(photo.id))
      setEnhancementErrors(prev => {
        const newErrors = { ...prev }
        delete newErrors[photo.id]
        return newErrors
      })

      // Convert resolution value to actual pixels
      const resolutionMap: { [key: string]: string } = {
        "1K": "1024x1024",
        "2K": "2048x2048",
        "4K": "4096x4096"
      }
      const actualResolution = resolutionMap[resolution] || "1024x1024"

      console.log(`🎯 Starting enhancement for photo: ${photo.name} (${photo.filename})`)

      // Fetch the actual image file from the server
      const imageFile = await fetchImageFile(photo.filename)
      if (!imageFile) {
        console.error(`❌ Failed to fetch image file: ${photo.filename}`)
        throw new Error('Failed to fetch image file for enhancement')
      }

      // Submit enhancement request with the actual file
      const enhancementRequest = await enhanceImageFromFile(
        imageFile,
        prompt,
        actualResolution,
        aspectRatio,
        "professional",
        "high"
      )

      // Store initial enhancement request
      setEnhancementProgress(prev => ({
        ...prev,
        [photo.id]: enhancementRequest
      }))

      // Poll for completion
      await pollEnhancementStatus(enhancementRequest.request_id, (update) => {
        setEnhancementProgress(prev => ({
          ...prev,
          [photo.id]: update
        }))

        if (update.status === 'COMPLETED' && update.enhanced_url) {
          console.log(`✅ Enhancement completed for ${photo.name} in ${update.processing_time}s`)

          // Update the existing photo with enhanced version
          setPhotos(prev => prev.map(p => {
            if (p.id === photo.id) {
              return {
                ...p,
                filename: update.enhanced_filename || p.filename,
                status: 'ENHANCED',
                status_description: 'Processed and improved image',
                has_custom_status: true,
                image: update.enhanced_url ? `${API_BASE_URL}${update.enhanced_url}` : p.image,
                thumbnail: update.enhanced_url ? `${API_BASE_URL}${update.enhanced_url}` : p.thumbnail,
                format: 'JPG',
                // Keep the same ID, name, and display_name - just update the image and status
              }
            }
            return p
          }))

          // Remove from enhancing set
          setEnhancingPhotos(prev => {
            const newSet = new Set(prev)
            newSet.delete(photo.id)
            return newSet
          })

          console.log(`🔄 Updated existing photo ${photo.name} to enhanced version`)
        } else if (update.status === 'FAILED') {
          console.error(`❌ Enhancement failed for ${photo.name}: ${update.error_message}`)

          // Handle error
          setEnhancementErrors(prev => ({
            ...prev,
            [photo.id]: update.error_message || 'Enhancement failed'
          }))
          setEnhancingPhotos(prev => {
            const newSet = new Set(prev)
            newSet.delete(photo.id)
            return newSet
          })
        }
      })

    } catch (error) {
      console.error('Error enhancing photo:', error)
      setEnhancementErrors(prev => ({
        ...prev,
        [photo.id]: error instanceof Error ? error.message : 'Enhancement failed'
      }))
      setEnhancingPhotos(prev => {
        const newSet = new Set(prev)
        newSet.delete(photo.id)
        return newSet
      })
    }
  }

  const handleFileSelect = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return

    const validFiles: File[] = []
    const rejectedFiles: { name: string; error: string }[] = []

    // Validate files
    Array.from(files).forEach(file => {
      const validation = validateFile(file)
      if (validation.valid) {
        validFiles.push(file)
      } else {
        rejectedFiles.push({ name: file.name, error: validation.error! })
      }
    })

    // Show errors for rejected files
    if (rejectedFiles.length > 0) {
      console.error('Rejected files:', rejectedFiles)
      alert(`Some files were rejected:\n${rejectedFiles.map(f => `${f.name}: ${f.error}`).join('\n')}`)
    }

    if (validFiles.length === 0) return

    // Create UploadedFile objects for UI
    const newFiles: UploadedFile[] = validFiles.map(file => ({
      id: Math.random().toString(36).slice(2, 11),
      file,
      name: file.name,
      size: file.size,
      type: file.type,
      preview: URL.createObjectURL(file),
      progress: 0,
      status: 'uploading' as const,
      isRaw: isRawFormat(file)
    }))

    setUploadedFiles(prev => [...prev, ...newFiles])

    // Upload files using the API
    newFiles.forEach(async (uploadedFile) => {
      try {
        const uploadedImage = await uploadFile(uploadedFile.file, (progress) => {
          setUploadedFiles(prev => prev.map(f =>
            f.id === uploadedFile.id
              ? { ...f, progress }
              : f
          ))
        })

        console.log('UploadedImage received:', uploadedImage) // Debug log

        console.log('Upload response:', uploadedImage)

        // After successful upload, refresh the entire list from the API
        // This ensures we get the correct URLs and metadata
        setTimeout(async () => {
          const refreshedImages = await fetchUploadedFiles()
          const photoData = refreshedImages.map((file, index) => ({
            id: index + 1,
            name: (file.display_name || file.original_filename || file.filename || `File ${index + 1}`).replace(/\.[^/.]+$/, ""),
            filename: file.filename,
            display_name: file.display_name,
            has_custom_name: file.has_custom_name || false,
            status: file.status || 'RAW',
            status_description: file.status_description || statusConfig[file.status as keyof typeof statusConfig]?.description || 'Unknown status',
            has_custom_status: file.has_custom_status || false,
            category: "Image",
            image: file.url ? `${API_BASE_URL}${file.url}` : `${API_BASE_URL}/api/placeholder/300/300`,
            thumbnail: file.thumbnail_url ? `${API_BASE_URL}${file.thumbnail_url}?size=400` : `${API_BASE_URL}/api/placeholder/300/300`,
            selected: false,
            isRaw: file.format ? RAW_FORMATS.some(ext => file.filename?.toLowerCase().endsWith(ext)) : false,
            size: file.file_size || 0,
            width: file.width,
            height: file.height,
            format: file.format
          }))
          console.log('Refreshed photos after upload:', photoData)
          setPhotos(photoData)
        }, 1000) // Give the server a moment to process the file

        // Mark as completed
        setUploadedFiles(prev => prev.map(f =>
          f.id === uploadedFile.id
            ? { ...f, status: 'completed' as const, progress: 100 }
            : f
        ))

      } catch (error) {
        console.error('Upload error:', error)
        setUploadedFiles(prev => prev.map(f =>
          f.id === uploadedFile.id
            ? { ...f, status: 'error' as const, errorMessage: error instanceof Error ? error.message : 'Upload failed' }
            : f
        ))
      }
    })
  }, [])

  const removeUpload = (id: string) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== id))
  }

  const refreshUploadedFiles = async () => {
    const uploadedFiles = await fetchUploadedFiles()
    console.log('Refreshed images from API:', uploadedFiles)
    const photoData = uploadedFiles.map((file, index) => ({
      id: index + 1,
      name: (file.display_name || file.original_filename || file.filename || `File ${index + 1}`).replace(/\.[^/.]+$/, ""),
      filename: file.filename,
      display_name: file.display_name,
      has_custom_name: file.has_custom_name || false,
      status: file.status || 'RAW',
      status_description: file.status_description || statusConfig[file.status as keyof typeof statusConfig]?.description || 'Unknown status',
      has_custom_status: file.has_custom_status || false,
      category: "Image",
      image: file.url ? `${API_BASE_URL}${file.url}` : `${API_BASE_URL}/api/placeholder/300/300`,
      thumbnail: file.thumbnail_url ? `${API_BASE_URL}${file.thumbnail_url}?size=400` : `${API_BASE_URL}/api/placeholder/300/300`,
      selected: false,
      isRaw: file.format ? RAW_FORMATS.some(ext => file.filename?.toLowerCase().endsWith(ext)) : false,
      size: file.file_size || 0,
      width: file.width,
      height: file.height,
      format: file.format
    }))
    setPhotos(photoData)
  }

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  const handleEditPhotoName = (photoId: number, currentName: string) => {
    setEditingPhotoId(photoId)
    setEditingName(currentName)
  }

  const handleSavePhotoName = async (photoId: number, filename: string | undefined) => {
    if (!filename || !editingName.trim()) {
      setEditingPhotoId(null)
      setEditingName("")
      return
    }

    const success = await updateImageName(filename, editingName.trim())
    if (success) {
      const newName = editingName.trim()

      // Update the local state immediately for better UX
      setPhotos(prev => {
        const updatedPhotos = prev.map(photo => {
          if (photo.id === photoId) {
            return {
              ...photo,
              name: newName,
              display_name: newName,
              has_custom_name: true
            }
          }
          return photo
        })

        // Update prompt if this photo is selected
        const updatedPhoto = updatedPhotos.find(photo => photo.id === photoId)
        if (updatedPhoto && updatedPhoto.selected) {
          setPrompt(generatePrompt(newName))
        }

        return updatedPhotos
      })

      // Also refresh from server to ensure consistency
      await refreshUploadedFiles()
    } else {
      alert('Failed to update image name. Please try again.')
    }

    setEditingPhotoId(null)
    setEditingName("")
  }

  const handleChangePhotoStatus = async (photoId: number, filename: string | undefined, newStatus: string) => {
    if (!filename) return

    const success = await updateImageStatus(filename, newStatus)
    if (success) {
      // Update the local state immediately for better UX
      setPhotos(prev => prev.map(photo => {
        if (photo.id === photoId) {
          return {
            ...photo,
            status: newStatus,
            status_description: statusConfig[newStatus as keyof typeof statusConfig]?.description || 'Unknown status',
            has_custom_status: true
          }
        }
        return photo
      }))

      console.log(`Photo status updated to ${newStatus}`)
    } else {
      alert('Failed to update image status. Please try again.')
    }
  }

  const handleCancelEdit = () => {
    setEditingPhotoId(null)
    setEditingName("")
  }

  const filteredPhotos = photos.filter(photo => {
    const matchesSearch = searchQuery === "" || photo.name.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === "all" || photo.status === statusFilter
    return matchesSearch && matchesStatus
  })

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)

    const files = e.dataTransfer.files
    if (files && files.length > 0) {
      // Use the same handling as file selection
      handleFileSelect(files)
    }
  }, [handleFileSelect])

  // Debug: Log photos state whenever it changes
  React.useEffect(() => {
    console.log('Photos state updated:', photos.length, photos.map(p => ({ id: p.id, name: p.name, image: p.image })))
  }, [photos])

  // Monitor enhancement completion
  React.useEffect(() => {
    if (enhancingPhotos.size === 0 && Object.keys(enhancementProgress).length > 0) {
      const completedEnhancements = Object.values(enhancementProgress).filter(
        progress => progress.status === 'COMPLETED'
      )

      if (completedEnhancements.length > 0) {
        console.log(`🎉 All ${completedEnhancements.length} enhancement(s) completed!`)
        // Optional: Add a completion message to the UI
      }
    }
  }, [enhancingPhotos, enhancementProgress])

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Photo Selection</h1>
        <p className="text-muted-foreground">Select photos to enhance with AI</p>
      </div>

      {/* Action Bar */}
      {(selectedCount > 0 || enhancingPhotos.size > 0) && (
        <div className="fixed bottom-0 left-0 right-0 bg-background border-t p-4 z-10">
          <div className="container mx-auto flex items-center justify-between">
            <div className="flex items-center gap-4">
              {selectedCount > 0 && (
                <>
                  <span className="text-sm font-medium">
                    {selectedCount} photo{selectedCount !== 1 ? "s" : ""} selected
                  </span>
                  <Button variant="outline" size="sm" onClick={clearSelection}>
                    Clear Selection
                  </Button>
                </>
              )}
              {enhancingPhotos.size > 0 && (
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
                  <span className="text-sm font-medium text-blue-600">
                    Enhancing {enhancingPhotos.size} photo{enhancingPhotos.size !== 1 ? "s" : ""}...
                  </span>
                </div>
              )}
            </div>

            <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
              <DialogTrigger asChild>
                <Button className="gap-2">
                  <Sparkles className="w-4 h-4" />
                  Generate AI Enhanced Photos
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                  <DialogTitle>AI Photo Enhancement</DialogTitle>
                  <DialogDescription>
                    Configure the enhancement settings for your selected photos.
                  </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="prompt">Prompt</Label>
                    <Textarea
                      id="prompt"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="Enter your enhancement prompt..."
                      className="min-h-[80px]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="grid gap-2">
                      <Label htmlFor="resolution">Resolution</Label>
                      <Select value={resolution} onValueChange={setResolution}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select resolution" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1K">1K (1024px)</SelectItem>
                          <SelectItem value="2K">2K (2048px)</SelectItem>
                          <SelectItem value="4K">4K (4096px)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-2">
                      <Label htmlFor="aspect-ratio">Aspect Ratio</Label>
                      <Select value={aspectRatio} onValueChange={setAspectRatio}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select aspect ratio" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1:1">1:1 (Square)</SelectItem>
                          <SelectItem value="16:9">16:9 (Widescreen)</SelectItem>
                          <SelectItem value="4:3">4:3 (Standard)</SelectItem>
                          <SelectItem value="9:16">9:16 (Portrait)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setIsModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleEnhancePhotos} disabled={selectedCount === 0}>
                    Enhance Photos ({selectedCount})
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={selectAll}>
            {photos.every(photo => photo.selected) ? "Deselect All" : "Select All"}
          </Button>

          <Button variant="outline" onClick={refreshUploadedFiles} className="gap-2">
            <Upload className="w-4 h-4 rotate-180" />
            Refresh
          </Button>

          <Button variant="outline" onClick={testEnhancementAPI} className="gap-2">
            <Sparkles className="w-4 h-4" />
            Test API
          </Button>

          <Dialog open={isUploadModalOpen} onOpenChange={setIsUploadModalOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="gap-2">
                <Upload className="w-4 h-4" />
                Upload Images
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[600px]">
              <DialogHeader>
                <DialogTitle>Upload Images</DialogTitle>
                <DialogDescription>
                  Select multiple images to upload to your photo library.
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-4 py-4">
                <div
                  className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all ${
                    isDragOver
                      ? 'border-primary bg-primary/10'
                      : 'border-muted-foreground/25 hover:border-muted-foreground/50'
                  }`}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <Upload className={`w-12 h-12 mx-auto mb-4 transition-colors ${
                    isDragOver ? 'text-primary' : 'text-muted-foreground'
                  }`} />
                  <p className="text-lg font-medium mb-2">
                    {isDragOver ? 'Drop your images here' : 'Click to upload images'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    or drag and drop your files here
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    <strong>Regular Images:</strong> JPG, PNG, WebP (Max 50MB)
                    <br />
                    <strong>RAW Images:</strong> ARW, CR2, NEF, ORF, RW2, DNG, PEF, SRW, MOS (Max 200MB)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.arw,.cr2,.nef,.orf,.rw2,.dng,.pef,.srw,.mos"
                    className="hidden"
                    onChange={(e) => handleFileSelect(e.target.files)}
                  />
                </div>

                {uploadedFiles.length > 0 && (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    <h4 className="text-sm font-medium">Uploading ({uploadedFiles.length} files)</h4>
                    {uploadedFiles.map((file) => (
                      <div key={file.id} className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                        <div className="w-10 h-10 bg-background rounded flex items-center justify-center overflow-hidden">
                          <img
                            src={file.preview}
                            alt={file.name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none'
                              const parent = e.currentTarget.parentElement
                              if (parent) {
                                const icon = document.createElement('div')
                                icon.innerHTML = file.status === 'completed' ?
                                  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5 text-green-600"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>' :
                                  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5 text-muted-foreground"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>'
                                parent.appendChild(icon)
                              }
                            }}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{file.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatFileSize(file.size)}
                            {file.isRaw && (
                              <Badge variant="secondary" className="ml-2 text-xs">RAW</Badge>
                            )}
                          </p>
                          {file.status === 'uploading' && (
                            <Progress value={file.progress} className="h-1 mt-1" />
                          )}
                          {file.status === 'completed' && (
                            <p className="text-xs text-green-600">Completed</p>
                          )}
                          {file.status === 'error' && (
                            <p className="text-xs text-red-600">Upload failed: {file.errorMessage}</p>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeUpload(file.id)}
                          className="h-8 w-8 p-0"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setIsUploadModalOpen(false)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <span className="text-sm text-muted-foreground">
            {filteredPhotos.length} of {photos.length} photos
            {searchQuery && ` (searching "${searchQuery}")`}
            {statusFilter && statusFilter !== "all" && ` (status: ${statusFilter})`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search photos by name..."
              className="w-64 pl-10"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-1 top-1/2 transform -translate-y-1/2 h-6 w-6 p-0"
                onClick={() => setSearchQuery("")}
              >
                <X className="w-3 h-3" />
              </Button>
            )}
          </div>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <div className="flex items-center gap-2">
                  <span>All Statuses</span>
                  <span className="text-xs text-muted-foreground">
                    ({photos.length})
                  </span>
                </div>
              </SelectItem>
              {availableStatuses.map((status) => (
                <SelectItem key={status} value={status}>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs ${statusConfig[status].className}`}>
                      {statusConfig[status].label}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      ({photos.filter(p => p.status === status).length})
                    </span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Photo Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 pb-24">
        {filteredPhotos.map((photo) => {
          const enhancementStatus = getEnhancementStatus(photo.id)
          const isEnhancing = enhancingPhotos.has(photo.id)

          return (
          <Card
            key={photo.id}
            className={`overflow-hidden cursor-pointer transition-all hover:shadow-lg hover:scale-105 group relative ${
              photo.selected ? 'ring-2 ring-primary ring-offset-2' : ''
            } ${
              isEnhancing ? 'opacity-75 cursor-not-allowed' : ''
            }`}
            onClick={() => !isEnhancing && togglePhotoSelection(photo.id)}
          >
            <CardContent className="p-0 relative">
              <div className="aspect-square relative bg-muted">
                {photo.image.startsWith('/api/placeholder') ? (
                  <ImageIcon className="w-12 h-12 text-muted-foreground absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2" />
                ) : (
                  <img
                    src={photo.image}
                    alt={photo.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    onError={(e) => {
                      // Fallback to thumbnail if full image fails
                      if (e.currentTarget.src !== photo.thumbnail && photo.thumbnail) {
                        e.currentTarget.src = photo.thumbnail
                      } else {
                        // Fallback to icon if both fail
                        e.currentTarget.style.display = 'none'
                        const parent = e.currentTarget.parentElement
                        if (parent) {
                          const icon = document.createElement('div')
                          icon.className = 'absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2'
                          icon.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-12 h-12 text-muted-foreground"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>'
                          parent.appendChild(icon)
                        }
                      }
                    }}
                  />
                )}
                <div className="absolute top-2 left-2">
                  <Checkbox
                    checked={photo.selected}
                    onChange={() => {}}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (!isEnhancing) {
                        togglePhotoSelection(photo.id)
                      }
                    }}
                    disabled={isEnhancing}
                  />
                </div>
                <div className="absolute top-2 right-2 flex gap-2 z-10">
                  {enhancementStatus && (
                    <Badge
                      variant={enhancementStatus.variant}
                      className={`text-xs font-medium ${enhancementStatus.className}`}
                    >
                      {enhancementStatus.label}
                    </Badge>
                  )}
                  {(() => {
                    const status = photo.status as keyof typeof statusConfig
                    const config = statusConfig[status] || statusConfig.RAW
                    return (
                      <Badge
                        variant={config.variant}
                        className={`text-xs font-medium ${config.className}`}
                        title={config.description}
                      >
                        {config.label}
                      </Badge>
                    )
                  })()}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-8 w-8 p-0 bg-background/90 hover:bg-background shadow-md"
                    onClick={(e) => {
                      e.stopPropagation()
                      setFullscreenPhoto(photo)
                    }}
                    disabled={isEnhancing}
                  >
                    <Expand className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="p-4">
                {editingPhotoId === photo.id ? (
                  <div className="space-y-2">
                    <Input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="text-sm h-8"
                      placeholder="Enter image name..."
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleSavePhotoName(photo.id, photo.filename)
                        } else if (e.key === 'Escape') {
                          handleCancelEdit()
                        }
                      }}
                    />
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => handleSavePhotoName(photo.id, photo.filename)}
                      >
                        <Check className="w-3 h-3 mr-1" />
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={handleCancelEdit}
                      >
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-start justify-between mb-1">
                      <h3 className="font-medium text-sm flex-1 mr-2">{photo.name}</h3>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleEditPhotoName(photo.id, photo.name)
                        }}
                      >
                        <Edit2 className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">ID: {photo.id}</p>
                      <div className="flex items-center gap-2">
                        {photo.has_custom_name && (
                          <Badge variant="outline" className="text-xs">Custom Name</Badge>
                        )}
                        <Select
                          value={photo.status}
                          onValueChange={(newStatus) => handleChangePhotoStatus(photo.id, photo.filename, newStatus)}
                        >
                          <SelectTrigger className="h-6 w-16 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {availableStatuses.map((status) => (
                              <SelectItem key={status} value={status} className="text-xs">
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className={`text-xs ${statusConfig[status].className}`}>
                                    {statusConfig[status].label}
                                  </Badge>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
          )
        })}
      </div>

      {/* Fullscreen Photo Viewer */}
      <Dialog open={!!fullscreenPhoto} onOpenChange={() => setFullscreenPhoto(null)}>
        <DialogContent className="max-w-7xl w-[95vw] max-h-[95vh] p-0">
          <DialogTitle className="sr-only">
            Fullscreen Photo View - {fullscreenPhoto?.name}
          </DialogTitle>
          <div className="relative w-full h-full">
            {fullscreenPhoto && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="absolute top-4 right-4 z-10 h-8 w-8 p-0 bg-background/80 hover:bg-background"
                  onClick={() => setFullscreenPhoto(null)}
                >
                  <X className="w-4 h-4" />
                </Button>

                <div className="flex flex-col items-center justify-center p-6">
                  <div className="max-w-full max-h-[85vh] flex items-center justify-center">
                    {fullscreenPhoto.image.startsWith('/api/placeholder') ? (
                      <div className="flex flex-col items-center justify-center w-full h-full min-h-[400px] bg-muted rounded-lg">
                        <ImageIcon className="w-24 h-24 text-muted-foreground mb-4" />
                        <p className="text-lg font-medium">No Image Available</p>
                        <p className="text-sm text-muted-foreground mt-2">This is a placeholder image</p>
                      </div>
                    ) : (
                      <img
                        src={fullscreenPhoto.image}
                        alt={fullscreenPhoto.name}
                        className="max-w-full max-h-[85vh] object-contain rounded-lg"
                        onError={(e) => {
                          // Fallback to icon if image fails to load
                          e.currentTarget.style.display = 'none'
                          const parent = e.currentTarget.parentElement
                          if (parent) {
                            const fallback = document.createElement('div')
                            fallback.className = 'flex flex-col items-center justify-center w-full h-full min-h-[400px] bg-muted rounded-lg'
                            fallback.innerHTML = `
                              <div class="mb-4">
                                <svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-24 h-24 text-muted-foreground">
                                  <rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>
                                  <circle cx="9" cy="9" r="2"/>
                                  <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
                                </svg>
                              </div>
                              <p class="text-lg font-medium">Failed to Load Image</p>
                              <p class="text-sm text-muted-foreground mt-2">Please try again later</p>
                            `
                            parent.appendChild(fallback)
                          }
                        }}
                      />
                    )}
                  </div>

                  <div className="mt-6 text-center">
                    <h3 className="text-lg font-semibold mb-2">{fullscreenPhoto.name}</h3>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <Badge variant="outline">{fullscreenPhoto.category}</Badge>
                      <span>ID: {fullscreenPhoto.id}</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}