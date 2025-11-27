from fastapi import APIRouter, File, UploadFile, HTTPException, Form
from fastapi.responses import JSONResponse, FileResponse
from pathlib import Path
import aiofiles
import os
import time
import rawpy
import imageio.v2 as imageio
import json
import requests
from PIL import Image
from typing import Optional, List, Tuple, Dict, Any
from io import BytesIO
from pydantic import BaseModel
from enum import Enum

# NanoBanana API Enums
class ProResolution(Enum):
    RES_1K = "1K"
    RES_2K = "2K"
    RES_4K = "4K"

class ProAspectRatio(Enum):
    SQUARE = "1:1"
    LANDSCAPE = "16:9"
    LANDSCAPE_4_3 = "4:3"
    PORTRAIT = "9:16"
    PORTRAIT_4_3 = "4:3"

# NanoBanana API Client Class
class NanoBananaAPI:
    def __init__(self, api_key: str, base_url: str = "https://api.nanobananaapi.ai"):
        self.api_key = api_key
        self.base_url = base_url
        self.headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        }

    def generate_pro_image(
        self,
        prompt: str,
        callback_url: str,
        image_urls: Optional[List[str]] = None,
        resolution: Optional[ProResolution] = None,
        aspect_ratio: Optional[ProAspectRatio] = None
    ) -> Dict[str, Any]:
        """
        Generate high-quality images using NanoBanana Pro model.

        Args:
            prompt: Text description of the image you want to generate
            callback_url: URL to receive task completion notifications (required)
            image_urls: Input images to transform or use as reference (supports up to 8 images)
            resolution: Resolution of the generated image (1K, 2K, 4K)
            aspect_ratio: Aspect ratio of the generated image

        Returns:
            Dictionary containing task ID and response status

        Raises:
            requests.exceptions.RequestException: For network errors
            ValueError: For invalid parameters
        """
        # Validate parameters
        if not prompt or not prompt.strip():
            raise ValueError("Prompt cannot be empty")

        if not callback_url:
            raise ValueError("Callback URL is required")

        if image_urls and len(image_urls) > 8:
            raise ValueError("Maximum 8 image URLs are supported")

        # Prepare request payload
        payload = {
            "prompt": prompt,
            "callBackUrl": callback_url
        }

        if image_urls:
            payload["imageUrls"] = image_urls

        if resolution:
            payload["resolution"] = resolution.value

        if aspect_ratio:
            payload["aspectRatio"] = aspect_ratio.value

        # Make API request
        try:
            response = requests.post(
                f"{self.base_url}/api/v1/nanobanana/generate-pro",
                headers=self.headers,
                json=payload,
                timeout=30
            )

            response.raise_for_status()
            return response.json()

        except requests.exceptions.HTTPError as e:
            error_data = response.json() if response.content else {}
            error_msg = error_data.get('message', error_data.get('msg', 'Unknown error'))
            raise requests.exceptions.RequestException(
                f"HTTP {response.status_code}: {error_msg}"
            ) from e
        except requests.exceptions.RequestException as e:
            raise requests.exceptions.RequestException(
                f"Request failed: {str(e)}"
            ) from e

router = APIRouter(
    prefix="/api/v1",
    tags=["api"]
)

# Allowed file extensions
ALLOWED_IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp'}
ALLOWED_RAW_EXTENSIONS = {'.arw', '.cr2', '.nef', '.orf', '.rw2', '.dng', '.pef', '.srw', '.mos'}
ALLOWED_EXTENSIONS = ALLOWED_IMAGE_EXTENSIONS | ALLOWED_RAW_EXTENSIONS

# Image status constants
IMAGE_STATUSES = {
    "RAW": "Original uploaded image",
    "ENHANCED": "Processed and improved image",
    "PROCESSING": "Currently being processed",
    "PUBLISHED": "Ready for display/shopping",
    "ARCHIVED": "Old or hidden image"
}
DEFAULT_STATUS = "RAW"

# Enhancement constants
ENHANCEMENT_REQUESTS_FILE = Path("uploads/enhancement_requests.json")
ENHANCEMENT_STATUSES = {
    "PENDING": "Request received, waiting to be processed",
    "PROCESSING": "Currently being enhanced",
    "COMPLETED": "Enhancement completed successfully",
    "FAILED": "Enhancement failed or error occurred"
}

# Pydantic models for enhancement
class EnhancementRequest(BaseModel):
    prompt: str
    resolution: Optional[str] = "1024x1024"
    aspect_ratio: Optional[str] = "1:1"
    style: Optional[str] = "professional"
    quality: Optional[str] = "high"
    additional_info: Optional[Dict[str, Any]] = {}

class EnhancementResponse(BaseModel):
    request_id: str
    original_filename: str
    prompt: str
    resolution: str
    aspect_ratio: str
    status: str
    created_at: float
    updated_at: float
    enhanced_filename: Optional[str] = None
    enhanced_url: Optional[str] = None
    error_message: Optional[str] = None
    processing_time: Optional[float] = None

# File size limits (in bytes)
MAX_IMAGE_SIZE = 50 * 1024 * 1024  # 50MB for regular images
MAX_RAW_SIZE = 200 * 1024 * 1024   # 200MB for raw images

# Metadata file for storing custom image names
METADATA_FILE = Path("uploads/image_metadata.json")

def load_metadata() -> dict:
    """Load image metadata from JSON file"""
    if not METADATA_FILE.exists():
        return {}

    try:
        with open(METADATA_FILE, 'r') as f:
            return json.load(f)
    except:
        return {}

async def save_metadata(metadata: dict) -> bool:
    """Save image metadata to JSON file"""
    try:
        async with aiofiles.open(METADATA_FILE, 'w') as f:
            await f.write(json.dumps(metadata, indent=2, default=str))
        return True
    except:
        return False

async def get_custom_name(filename: str) -> Optional[str]:
    """Get custom name for an image"""
    metadata = load_metadata()
    return metadata.get(filename, {}).get("custom_name")

async def set_custom_name(filename: str, custom_name: str) -> bool:
    """Set custom name for an image"""
    metadata = load_metadata()
    if filename not in metadata:
        metadata[filename] = {}
    metadata[filename]["custom_name"] = custom_name
    metadata[filename]["updated_at"] = time.time()
    return await save_metadata(metadata)

async def get_image_status(filename: str) -> str:
    """Get status for an image"""
    metadata = load_metadata()
    return metadata.get(filename, {}).get("status", DEFAULT_STATUS)

async def set_image_status(filename: str, status: str) -> bool:
    """Set status for an image"""
    metadata = load_metadata()
    if filename not in metadata:
        metadata[filename] = {}
    metadata[filename]["status"] = status
    metadata[filename]["status_updated_at"] = time.time()
    return await save_metadata(metadata)

async def get_image_metadata(filename: str) -> dict:
    """Get all metadata for an image"""
    metadata = load_metadata()
    return metadata.get(filename, {
        "status": DEFAULT_STATUS,
        "has_custom_name": False,
        "has_custom_status": False
    })

async def set_image_metadata(filename: str, metadata_updates: dict) -> bool:
    """Set multiple metadata fields for an image"""
    metadata = load_metadata()
    if filename not in metadata:
        metadata[filename] = {}

    metadata[filename].update(metadata_updates)
    metadata[filename]["updated_at"] = time.time()

    # Set flags for easier querying
    metadata[filename]["has_custom_name"] = bool(metadata[filename].get("custom_name"))
    metadata[filename]["has_custom_status"] = bool(metadata[filename].get("status"))

    return await save_metadata(metadata)

# Enhancement request management functions
def load_enhancement_requests() -> dict:
    """Load enhancement requests from JSON file"""
    if not ENHANCEMENT_REQUESTS_FILE.exists():
        return {}

    try:
        with open(ENHANCEMENT_REQUESTS_FILE, 'r') as f:
            return json.load(f)
    except:
        return {}

async def save_enhancement_requests(requests: dict) -> bool:
    """Save enhancement requests to JSON file"""
    try:
        async with aiofiles.open(ENHANCEMENT_REQUESTS_FILE, 'w') as f:
            await f.write(json.dumps(requests, indent=2, default=str))
        return True
    except:
        return False

def generate_request_id() -> str:
    """Generate unique enhancement request ID"""
    return f"enh_{int(time.time())}_{os.urandom(4).hex()}"

def convert_raw_to_jpg(raw_path: Path, output_path: Path, quality: int = 85) -> Tuple[bool, str]:
    """
    Convert RAW file to JPG format

    Args:
        raw_path: Path to the RAW file
        output_path: Path where the JPG should be saved
        quality: JPEG quality (1-100)

    Returns:
        Tuple of (success: bool, message: str)
    """
    try:
        with rawpy.imread(str(raw_path)) as raw:
            # Post-process the RAW file
            rgb = raw.postprocess(
                use_camera_wb=True,      # Use camera white balance from your camera
                output_bps=8             # 8-bit output (good for jpg)
            )

        # Save as JPG using imageio
        imageio.imwrite(str(output_path), rgb, quality=quality)
        return True, f"Successfully converted {raw_path.name} to JPG"

    except Exception as e:
        return False, f"Failed to convert RAW file: {str(e)}"

# NanoBanana Pro API Configuration and Helper Functions
API_KEY = "45f996cbccd0ca51b5c3e7ec718f24a4"
CALLBACK_URL = "http://localhost:8000/api/v1/enhance/callback"

def upload_tmpfile(file_path: str) -> str:
    """
    Upload a file to tmpfiles.org and return the direct download URL

    Args:
        file_path: Path to the file to upload

    Returns:
        Direct download URL for the uploaded file
    """
    try:
        url = "https://tmpfiles.org/api/v1/upload"

        with open(file_path, "rb") as f:
            files = {"file": f}
            r = requests.post(url, files=files)

        if r.status_code != 200:
            raise Exception(f"Upload failed with status {r.status_code}")

        data = r.json()
        file_page = data["data"]["url"]               # HTML page
        direct = file_page.replace("org/", "org/dl/")  # Direct download

        return direct
    except Exception as e:
        raise Exception(f"Failed to upload file: {str(e)}")

def create_pro_image_request(
    api_key: str,
    prompt: str,
    callback_url: str,
    image_urls: Optional[List[str]] = None,
    resolution: Optional[ProResolution] = None,
    aspect_ratio: Optional[ProAspectRatio] = None
) -> Dict[str, Any]:
    """
    Helper function for NanoBanana Pro high-quality image generation.

    Args:
        api_key: Your NanoBanana API key
        prompt: Text description of the image to generate
        callback_url: URL to receive completion notifications (required)
        image_urls: Input images to transform or use as reference (up to 8 images)
        resolution: Resolution of the generated image (1K, 2K, 4K)
        aspect_ratio: Aspect ratio of the generated image

    Returns:
        API response dictionary with task ID
    """
    client = NanoBananaAPI(api_key)
    return client.generate_pro_image(
        prompt=prompt,
        callback_url=callback_url,
        image_urls=image_urls,
        resolution=resolution,
        aspect_ratio=aspect_ratio
    )

@router.get("/items")
async def get_items():
    """Get all items"""
    return {
        "items": [
            {"id": 1, "name": "Sample Item 1", "price": 10.99},
            {"id": 2, "name": "Sample Item 2", "price": 24.99}
        ]
    }

@router.get("/items/{item_id}")
async def get_item(item_id: int):
    """Get a specific item by ID"""
    if item_id not in [1, 2]:
        return {"error": "Item not found"}

    items = {
        1: {"id": 1, "name": "Sample Item 1", "price": 10.99},
        2: {"id": 2, "name": "Sample Item 2", "price": 24.99}
    }
    return {"item": items[item_id]}

@router.post("/upload")
async def upload_image(file: UploadFile = File(...)):
    """Upload an image file (JPG, PNG, WebP, or raw formats like ARW)"""

    # Validate file extension
    file_ext = Path(file.filename).suffix.lower()
    if file_ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format. Allowed formats: {', '.join(ALLOWED_EXTENSIONS)}"
        )

    # Check file size
    file.file.seek(0, 2)  # Move to end
    file_size = file.file.tell()
    file.file.seek(0)  # Reset position

    # Determine appropriate size limit and storage directory
    if file_ext in ALLOWED_RAW_EXTENSIONS:
        if file_size > MAX_RAW_SIZE:
            raise HTTPException(
                status_code=400,
                detail=f"File too large. Maximum size for RAW images: {MAX_RAW_SIZE // (1024*1024)}MB"
            )
        storage_dir = Path("uploads/raw")
    else:
        if file_size > MAX_IMAGE_SIZE:
            raise HTTPException(
                status_code=400,
                detail=f"File too large. Maximum size for images: {MAX_IMAGE_SIZE // (1024*1024)}MB"
            )
        storage_dir = Path("uploads/images")

    # Ensure storage directories exist
    storage_dir.mkdir(parents=True, exist_ok=True)
    Path("uploads/images").mkdir(parents=True, exist_ok=True)

    # Generate unique filename
    timestamp = int(time.time())
    safe_filename = f"{timestamp}_{file.filename.replace(' ', '_').replace('/', '_')}"
    file_path = storage_dir / safe_filename

    # Save file
    try:
        async with aiofiles.open(file_path, 'wb') as f:
            await f.write(await file.read())
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {str(e)}")

    file_type = "raw" if file_ext in ALLOWED_RAW_EXTENSIONS else "image"
    conversion_result = None
    converted_filename = None

    # If it's a RAW file, convert to JPG and save to images directory
    if file_ext in ALLOWED_RAW_EXTENSIONS:
        # Generate filename for converted JPG
        base_name = Path(file.filename).stem
        converted_filename = f"{timestamp}_{base_name}.jpg"
        converted_path = Path("uploads/images") / converted_filename

        # Convert RAW to JPG
        success, message = convert_raw_to_jpg(file_path, converted_path)
        conversion_result = {"success": success, "message": message}

        if not success:
            # Clean up the RAW file if conversion failed
            os.remove(file_path)
            raise HTTPException(status_code=500, detail=f"RAW conversion failed: {message}")

    # Additional validation for image files (not raw files)
    else:
        try:
            with Image.open(file_path) as img:
                # Just check if we can open the image and get basic info
                img_format = img.format
                if not img_format:
                    raise Exception("Unable to determine image format")
        except Exception as e:
            # Clean up invalid file
            os.remove(file_path)
            raise HTTPException(status_code=400, detail=f"Invalid image file: {str(e)}")

    # Prepare response
    response_data = {
        "message": "File uploaded successfully",
        "filename": safe_filename,
        "original_filename": file.filename,
        "file_type": file_type,
        "file_size": file_size,
        "file_path": str(file_path),
        "format": file_ext.upper()
    }

    # Add conversion info if RAW file was processed
    if conversion_result:
        response_data.update({
            "conversion": conversion_result,
            "converted_filename": converted_filename,
            "converted_file_path": f"uploads/images/{converted_filename}",
            "note": "RAW file has been converted to JPG for immediate display"
        })

        # Set metadata for converted image (default status for converted images)
        if converted_filename:
            await set_image_status(converted_filename, "ENHANCED")

    # Set default status for uploaded file
    await set_image_status(safe_filename, DEFAULT_STATUS)

    # Add status info to response
    response_data.update({
        "status": await get_image_status(converted_filename if converted_filename else safe_filename),
        "available_statuses": list(IMAGE_STATUSES.keys())
    })

    return JSONResponse(response_data)

@router.get("/uploads")
async def list_uploads():
    """List all uploaded files"""
    try:
        uploads = {}

        # List images
        image_dir = Path("uploads/images")
        if image_dir.exists():
            uploads["images"] = [
                {
                    "filename": f.name,
                    "path": str(f),
                    "size": f.stat().st_size,
                    "type": "image"
                }
                for f in image_dir.iterdir() if f.is_file()
            ]
        else:
            uploads["images"] = []

        # List raw files
        raw_dir = Path("uploads/raw")
        if raw_dir.exists():
            uploads["raw"] = [
                {
                    "filename": f.name,
                    "path": str(f),
                    "size": f.stat().st_size,
                    "type": "raw"
                }
                for f in raw_dir.iterdir() if f.is_file()
            ]
        else:
            uploads["raw"] = []

        return {"uploads": uploads, "total_files": len(uploads["images"]) + len(uploads["raw"])}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list files: {str(e)}")

@router.get("/images/{filename}")
async def get_image(filename: str):
    """Serve an image file by filename (regular images only)"""

    # Only check images directory, exclude raw files
    image_path = Path("uploads/images") / filename

    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    # Determine media type based on file extension
    file_ext = Path(filename).suffix.lower()
    media_types = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.bmp': 'image/bmp'
    }

    media_type = media_types.get(file_ext, 'application/octet-stream')

    return FileResponse(
        path=str(image_path),
        filename=filename,
        media_type=media_type
    )

@router.get("/images/{filename}/thumbnail")
async def get_image_thumbnail(filename: str, size: int = 200):
    """Generate and serve a thumbnail for an image"""

    # Check if file exists (only for regular images)
    image_path = Path("uploads/images") / filename

    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    file_ext = Path(filename).suffix.lower()

    try:
        # Open and create thumbnail
        with Image.open(image_path) as img:
            # Convert RGBA to RGB for JPEG compatibility
            if img.mode in ('RGBA', 'LA', 'P'):
                background = Image.new('RGB', img.size, (255, 255, 255))
                if img.mode == 'P':
                    img = img.convert('RGBA')
                background.paste(img, mask=img.split()[-1] if img.mode == 'RGBA' else None)
                img = background

            # Create thumbnail
            img.thumbnail((size, size), Image.Resampling.LANCZOS)

            # Save to bytes buffer
            buffer = BytesIO()

            # Determine output format
            output_format = 'JPEG' if file_ext in ['.jpg', '.jpeg'] else 'PNG'
            img.save(buffer, format=output_format, quality=85)
            buffer.seek(0)

            # Return image data
            media_type = 'image/jpeg' if output_format == 'JPEG' else 'image/png'

            from fastapi.responses import Response
            return Response(
                content=buffer.getvalue(),
                media_type=media_type,
                headers={"Cache-Control": "public, max-age=86400"}  # Cache for 1 day
            )

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to generate thumbnail: {str(e)}")

@router.get("/images")
async def get_images_info(status: Optional[str] = None):
    """Get information about all uploaded regular images with URLs for frontend"""

    try:
        images = []

        # Validate status filter
        if status and status not in IMAGE_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status '{status}'. Valid statuses: {', '.join(IMAGE_STATUSES.keys())}"
            )

        # Only get regular images from uploads/images directory
        image_dir = Path("uploads/images")
        if image_dir.exists():
            for file_path in image_dir.iterdir():
                if file_path.is_file():
                    file_ext = file_path.suffix.lower()

                    # Only include regular image formats, exclude RAW files
                    if file_ext not in ALLOWED_IMAGE_EXTENSIONS:
                        continue

                    # Get file stats
                    stat = file_path.stat()

                    # Get image metadata including status
                    metadata = await get_image_metadata(file_path.name)

                    # Skip if status filter is applied and doesn't match
                    if status and metadata.get("status") != status:
                        continue

                    image_info = {
                        "filename": file_path.name,
                        "original_filename": "_".join(file_path.name.split("_")[1:]) if "_" in file_path.name else file_path.name,
                        "file_type": "image",
                        "file_size": stat.st_size,
                        "upload_time": stat.st_mtime,
                        "url": f"/api/v1/images/{file_path.name}",
                        "thumbnail_url": f"/api/v1/images/{file_path.name}/thumbnail",
                        "format": file_ext.upper(),
                        "status": metadata.get("status", DEFAULT_STATUS),
                        "status_description": IMAGE_STATUSES.get(metadata.get("status", DEFAULT_STATUS), ""),
                        "has_custom_status": metadata.get("has_custom_status", False)
                    }

                    # Add image dimensions
                    try:
                        with Image.open(file_path) as img:
                            image_info.update({
                                "width": img.width,
                                "height": img.height,
                                "mode": img.mode
                            })
                    except:
                        # If we can't read the image, just skip dimensions
                        pass

                    # Add custom name if exists
                    custom_name = metadata.get("custom_name")
                    if custom_name:
                        image_info["display_name"] = custom_name
                        image_info["original_filename"] = custom_name
                        image_info["has_custom_name"] = True
                    else:
                        # Try to clean up original filename (remove timestamp prefix)
                        orig_name = "_".join(file_path.name.split("_")[1:]) if "_" in file_path.name else file_path.name
                        image_info["display_name"] = orig_name
                        image_info["has_custom_name"] = False

                    images.append(image_info)

        # Sort by upload time (newest first)
        images.sort(key=lambda x: x["upload_time"], reverse=True)

        # Calculate status counts
        status_counts = {}
        for status_name in IMAGE_STATUSES.keys():
            status_counts[status_name] = len([img for img in images if img["status"] == status_name])

        return {
            "images": images,
            "total_count": len(images),
            "status_counts": status_counts,
            "available_statuses": IMAGE_STATUSES,
            "filter_status": status
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get images info: {str(e)}")

@router.delete("/images/{filename}")
async def delete_image(filename: str):
    """Delete an uploaded image (regular images only)"""

    # Only check images directory
    image_path = Path("uploads/images") / filename

    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    try:
        os.remove(image_path)
        return {"message": f"Image '{filename}' deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete image: {str(e)}")

@router.put("/images/{filename}/name")
async def update_image_name(filename: str, name_data: dict):
    """Update the display name of an image"""

    # Validate that the image exists
    image_path = Path("uploads/images") / filename
    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    # Get the new name from request body
    new_name = name_data.get("name")
    if not new_name:
        raise HTTPException(status_code=400, detail="Name is required")

    # Validate name (basic validation)
    if len(new_name.strip()) == 0:
        raise HTTPException(status_code=400, detail="Name cannot be empty")

    if len(new_name) > 200:
        raise HTTPException(status_code=400, detail="Name too long (max 200 characters)")

    try:
        # Save the custom name
        success = await set_custom_name(filename, new_name.strip())
        if not success:
            raise HTTPException(status_code=500, detail="Failed to save name")

        return {
            "message": "Image name updated successfully",
            "filename": filename,
            "new_name": new_name.strip(),
            "display_name": new_name.strip()
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update image name: {str(e)}")

@router.get("/images/{filename}/name")
async def get_image_name(filename: str):
    """Get the display name of an image"""

    # Validate that the image exists
    image_path = Path("uploads/images") / filename
    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    try:
        # Get custom name
        custom_name = await get_custom_name(filename)

        if custom_name:
            return {
                "filename": filename,
                "display_name": custom_name,
                "has_custom_name": True
            }
        else:
            # Return original filename if no custom name
            orig_name = "_".join(filename.split("_")[1:]) if "_" in filename else filename
            return {
                "filename": filename,
                "display_name": orig_name,
                "has_custom_name": False
            }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get image name: {str(e)}")

# Image enhancement endpoints
@router.post("/enhance", response_model=EnhancementResponse)
async def enhance_image(
    file: UploadFile = File(..., description="Image file to enhance"),
    prompt: str = Form(..., description="Enhancement prompt describing desired changes"),
    resolution: str = Form(default="2K", description="Target resolution (1K, 2K, 4K)"),
    aspect_ratio: str = Form(default="1:1", description="Aspect ratio (1:1, 16:9, 4:3)"),
    style: str = Form(default="professional", description="Style for enhancement"),
    quality: str = Form(default="high", description="Quality level"),
    additional_info: str = Form(default="{}", description="Additional JSON info for enhancement")
):
    """Submit an image enhancement request using NanoBanana Pro API"""

    try:
        # Validate file extension
        file_ext = Path(file.filename).suffix.lower()
        if file_ext not in ALLOWED_IMAGE_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file format. Allowed formats: {', '.join(ALLOWED_IMAGE_EXTENSIONS)}"
            )

        # Parse additional info
        try:
            additional_info_dict = json.loads(additional_info) if additional_info else {}
        except json.JSONDecodeError:
            additional_info_dict = {}

        # Generate unique request ID
        request_id = generate_request_id()

        # Save uploaded file temporarily
        timestamp = int(time.time())
        temp_filename = f"{timestamp}_{file.filename.replace(' ', '_')}"
        temp_path = Path("uploads/images") / temp_filename

        # Ensure directory exists
        Path("uploads/images").mkdir(parents=True, exist_ok=True)

        # Save the uploaded file
        async with aiofiles.open(temp_path, 'wb') as f:
            await f.write(await file.read())

        # Validate image (without corrupting the file)
        try:
            with Image.open(temp_path) as img:
                # Just check if we can open the image and get basic info
                img_format = img.format
                if not img_format:
                    raise Exception("Unable to determine image format")
        except Exception as e:
            # Clean up invalid file
            if temp_path.exists():
                os.remove(temp_path)
            raise HTTPException(status_code=400, detail=f"Invalid image file: {str(e)}")

        # Upload to tmpfiles.org for NanoBanana API
        try:
            direct_url = upload_tmpfile(str(temp_path))
        except Exception as e:
            # Clean up file if upload fails
            os.remove(temp_path)
            raise HTTPException(status_code=500, detail=f"Failed to upload image to processing service: {str(e)}")

        # Map string parameters to NanoBanana enums
        resolution_map = {
            "1K": ProResolution.RES_1K,
            "2K": ProResolution.RES_2K,
            "4K": ProResolution.RES_4K
        }

        aspect_ratio_map = {
            "1:1": ProAspectRatio.SQUARE,
            "16:9": ProAspectRatio.LANDSCAPE,
            "4:3": ProAspectRatio.LANDSCAPE_4_3,
            "9:16": ProAspectRatio.PORTRAIT,
            "3:4": ProAspectRatio.PORTRAIT_4_3
        }

        nb_resolution = resolution_map.get(resolution.upper(), ProResolution.RES_2K)
        nb_aspect_ratio = aspect_ratio_map.get(aspect_ratio, ProAspectRatio.SQUARE)

        # Call NanoBanana Pro API
        try:
            result = create_pro_image_request(
                api_key=API_KEY,
                prompt=prompt,
                callback_url=CALLBACK_URL,
                image_urls=[direct_url],
                resolution=nb_resolution,
                aspect_ratio=nb_aspect_ratio
            )
        except Exception as e:
            # Clean up file if API call fails
            os.remove(temp_path)
            raise HTTPException(status_code=500, detail=f"Failed to submit enhancement request: {str(e)}")

        # Create enhancement request record
        current_time = time.time()
        enhancement_request = {
            "request_id": request_id,
            "nano_banana_task_id": result.get("task_id"),
            "original_filename": temp_filename,
            "prompt": prompt,
            "resolution": resolution,
            "aspect_ratio": aspect_ratio,
            "style": style,
            "quality": quality,
            "additional_info": additional_info_dict,
            "status": "PROCESSING",
            "created_at": current_time,
            "updated_at": current_time,
            "enhanced_filename": None,
            "enhanced_url": None,
            "error_message": None,
            "processing_time": None,
            "original_image_path": str(temp_path),
            "tmpfiles_url": direct_url
        }

        # Save request
        requests = load_enhancement_requests()
        requests[request_id] = enhancement_request
        await save_enhancement_requests(requests)

        # Set initial status for the original image
        await set_image_status(temp_filename, "PROCESSING")

        return EnhancementResponse(**enhancement_request)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create enhancement request: {str(e)}")

@router.get("/enhance/requests/{request_id}", response_model=EnhancementResponse)
async def get_enhancement_request(request_id: str):
    """Get status of an enhancement request"""

    try:
        requests = load_enhancement_requests()

        if request_id not in requests:
            raise HTTPException(status_code=404, detail="Enhancement request not found")

        request_data = requests[request_id]
        return EnhancementResponse(**request_data)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get enhancement request: {str(e)}")

@router.get("/enhance/requests")
async def list_enhancement_requests(status: Optional[str] = None):
    """List all enhancement requests with optional status filter"""

    try:
        # Validate status filter
        if status and status not in ENHANCEMENT_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status '{status}'. Valid statuses: {', '.join(ENHANCEMENT_STATUSES.keys())}"
            )

        requests = load_enhancement_requests()

        # Filter by status if provided
        if status:
            requests = {req_id: req_data for req_id, req_data in requests.items()
                       if req_data.get("status") == status}

        # Sort by created_at (newest first)
        sorted_requests = sorted(requests.items(),
                               key=lambda x: x[1].get("created_at", 0),
                               reverse=True)

        # Calculate status counts
        all_requests = load_enhancement_requests()
        status_counts = {}
        for status_name in ENHANCEMENT_STATUSES.keys():
            status_counts[status_name] = len([
                req_data for req_data in all_requests.values()
                if req_data.get("status") == status_name
            ])

        return {
            "requests": [EnhancementResponse(**req_data) for req_id, req_data in sorted_requests],
            "total_count": len(requests),
            "status_counts": status_counts,
            "available_statuses": ENHANCEMENT_STATUSES,
            "filter_status": status
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list enhancement requests: {str(e)}")

@router.put("/enhance/requests/{request_id}/status")
async def update_enhancement_status(request_id: str, status_data: dict):
    """Update the status of an enhancement request (for processing system)"""

    try:
        requests = load_enhancement_requests()

        if request_id not in requests:
            raise HTTPException(status_code=404, detail="Enhancement request not found")

        new_status = status_data.get("status")
        if not new_status:
            raise HTTPException(status_code=400, detail="Status is required")

        if new_status not in ENHANCEMENT_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status '{new_status}'. Valid statuses: {', '.join(ENHANCEMENT_STATUSES.keys())}"
            )

        # Update request
        request_data = requests[request_id]
        current_time = time.time()

        request_data["status"] = new_status
        request_data["updated_at"] = current_time

        # Add optional fields
        if "enhanced_filename" in status_data:
            request_data["enhanced_filename"] = status_data["enhanced_filename"]
            request_data["enhanced_url"] = f"/api/v1/images/{status_data['enhanced_filename']}"

        if "error_message" in status_data:
            request_data["error_message"] = status_data["error_message"]

        if "processing_time" in status_data:
            request_data["processing_time"] = status_data["processing_time"]

        await save_enhancement_requests(requests)

        return EnhancementResponse(**request_data)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update enhancement status: {str(e)}")

@router.get("/enhance/info")
async def get_enhancement_info():
    """Get enhancement system information and available options"""

    return {
        "available_resolutions": [
            "512x512", "1024x1024", "2048x2048", "1024x768", "1920x1080", "1080x1920"
        ],
        "available_aspect_ratios": [
            "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"
        ],
        "available_styles": [
            "professional", "photorealistic", "artistic", "minimalist", "dramatic"
        ],
        "available_qualities": [
            "low", "medium", "high", "ultra"
        ],
        "supported_formats": list(ALLOWED_IMAGE_EXTENSIONS),
        "status_descriptions": ENHANCEMENT_STATUSES,
        "max_file_size_mb": MAX_IMAGE_SIZE // (1024 * 1024)
    }

@router.post("/enhance/callback")
async def enhancement_callback(callback_data: dict):
    """
    Callback endpoint for NanoBanana Pro API to notify when enhancement is complete
    """
    try:
        task_id = callback_data.get("task_id")
        status = callback_data.get("status")
        result_url = callback_data.get("result_url")
        error_message = callback_data.get("error_message")

        if not task_id:
            raise HTTPException(status_code=400, detail="Missing task_id in callback")

        # Load enhancement requests
        requests = load_enhancement_requests()

        # Find the request by task_id or request_id
        request_data = None
        for req_id, req_data in requests.items():
            if req_data.get("request_id") == task_id or req_id == task_id:
                request_data = req_data
                break

        if not request_data:
            raise HTTPException(status_code=404, detail="Enhancement request not found")

        # Update request status
        current_time = time.time()

        if status == "completed" and result_url:
            # Download the enhanced image and save it
            try:
                response = requests.get(result_url, stream=True)
                if response.status_code == 200:
                    # Generate filename for enhanced image
                    original_filename = request_data["original_filename"]
                    base_name = Path(original_filename).stem
                    enhanced_filename = f"{int(time.time())}_enhanced_{base_name}.jpg"
                    enhanced_path = Path("uploads/images") / enhanced_filename

                    # Save the enhanced image
                    async with aiofiles.open(enhanced_path, 'wb') as f:
                        async for chunk in response.iter_content(chunk_size=8192):
                            await f.write(chunk)

                    # Update request data
                    request_data["status"] = "COMPLETED"
                    request_data["enhanced_filename"] = enhanced_filename
                    request_data["enhanced_url"] = f"/api/v1/images/{enhanced_filename}"
                    request_data["processing_time"] = current_time - request_data.get("created_at", current_time)

                    # Update image status to ENHANCED
                    await set_image_status(enhanced_filename, "ENHANCED")

                else:
                    request_data["status"] = "FAILED"
                    request_data["error_message"] = f"Failed to download enhanced image: HTTP {response.status_code}"

            except Exception as e:
                request_data["status"] = "FAILED"
                request_data["error_message"] = f"Failed to save enhanced image: {str(e)}"

        elif status == "failed":
            request_data["status"] = "FAILED"
            request_data["error_message"] = error_message or "Enhancement failed"

        else:
            request_data["status"] = "PROCESSING" if status == "processing" else "FAILED"

        request_data["updated_at"] = current_time

        # Save updated request
        await save_enhancement_requests(requests)

        return {"status": "success", "message": "Callback processed successfully"}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process callback: {str(e)}")

# Status management endpoints
@router.get("/images/{filename}/status")
async def get_image_status_endpoint(filename: str):
    """Get the status of an image"""

    # Validate that the image exists
    image_path = Path("uploads/images") / filename
    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    try:
        status = await get_image_status(filename)
        metadata = await get_image_metadata(filename)

        return {
            "filename": filename,
            "status": status,
            "status_description": IMAGE_STATUSES.get(status, ""),
            "has_custom_status": metadata.get("has_custom_status", False),
            "status_updated_at": metadata.get("status_updated_at"),
            "available_statuses": IMAGE_STATUSES
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get image status: {str(e)}")

@router.put("/images/{filename}/status")
async def update_image_status_endpoint(filename: str, status_data: dict):
    """Update the status of an image"""

    # Validate that the image exists
    image_path = Path("uploads/images") / filename
    if not image_path.exists():
        raise HTTPException(status_code=404, detail="Image not found")

    # Get the new status from request body
    new_status = status_data.get("status")
    if not new_status:
        raise HTTPException(status_code=400, detail="Status is required")

    # Validate status
    if new_status not in IMAGE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{new_status}'. Valid statuses: {', '.join(IMAGE_STATUSES.keys())}"
        )

    try:
        # Get current status to check if it's actually changing
        current_status = await get_image_status(filename)
        if current_status == new_status:
            return {
                "message": "Status unchanged",
                "filename": filename,
                "current_status": new_status,
                "status_description": IMAGE_STATUSES.get(new_status, "")
            }

        # Update the status
        success = await set_image_status(filename, new_status)
        if not success:
            raise HTTPException(status_code=500, detail="Failed to save status")

        metadata = await get_image_metadata(filename)

        return {
            "message": "Image status updated successfully",
            "filename": filename,
            "previous_status": current_status,
            "new_status": new_status,
            "status_description": IMAGE_STATUSES.get(new_status, ""),
            "status_updated_at": metadata.get("status_updated_at"),
            "has_custom_status": True
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update image status: {str(e)}")

@router.get("/statuses")
async def get_all_statuses():
    """Get all available image statuses with descriptions"""
    return {
        "statuses": IMAGE_STATUSES,
        "default_status": DEFAULT_STATUS,
        "total_status_types": len(IMAGE_STATUSES)
    }

@router.get("/images/status-summary")
async def get_status_summary():
    """Get a summary of all images by status"""
    try:
        images = []
        image_dir = Path("uploads/images")

        if image_dir.exists():
            for file_path in image_dir.iterdir():
                if file_path.is_file() and file_path.suffix.lower() in ALLOWED_IMAGE_EXTENSIONS:
                    metadata = await get_image_metadata(file_path.name)
                    status = metadata.get("status", DEFAULT_STATUS)
                    images.append({
                        "filename": file_path.name,
                        "status": status,
                        "display_name": metadata.get("custom_name", file_path.name)
                    })

        # Group by status
        status_groups = {}
        for status_name in IMAGE_STATUSES.keys():
            status_groups[status_name] = []

        for image in images:
            status = image["status"]
            if status in status_groups:
                status_groups[status].append(image)

        # Add counts
        summary = {
            "total_images": len(images),
            "status_summary": {}
        }

        for status_name, status_images in status_groups.items():
            summary["status_summary"][status_name] = {
                "count": len(status_images),
                "description": IMAGE_STATUSES[status_name],
                "images": status_images
            }

        return summary

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get status summary: {str(e)}")