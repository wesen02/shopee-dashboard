import requests
import json
from typing import Optional, List, Dict, Any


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
        image_urls: Optional[List[str]] = None
    ) -> Dict[str, Any]:
        """
        Generate high-quality images using NanoBanana Pro model (square 2K resolution).

        Args:
            prompt: Text description of the image you want to generate
            callback_url: URL to receive task completion notifications (required)
            image_urls: Input images to transform or use as reference (supports up to 8 images)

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
            "callBackUrl": callback_url,
            "resolution": "2K",
            "aspectRatio": "1:1"
        }

        if image_urls:
            payload["imageUrls"] = image_urls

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


def create_pro_image_request(
    api_key: str,
    prompt: str,
    callback_url: str,
    image_urls: Optional[List[str]] = None
) -> Dict[str, Any]:
    """
    Helper function for NanoBanana Pro high-quality image generation (square 2K resolution).

    Args:
        api_key: Your NanoBanana API key
        prompt: Text description of the image to generate
        callback_url: URL to receive completion notifications (required)
        image_urls: Input images to transform or use as reference (up to 8 images)

    Returns:
        API response dictionary with task ID
    """
    client = NanoBananaAPI(api_key)
    return client.generate_pro_image(
        prompt=prompt,
        callback_url=callback_url,
        image_urls=image_urls
    )


def upload_tmpfile(file_path: str) -> str:
    url = "https://tmpfiles.org/api/v1/upload"

    files = {"file": open(file_path, "rb")}
    r = requests.post(url, files=files)

    data = r.json()
    file_page = data["data"]["url"]               # HTML page
    direct = file_page.replace("org/", "org/dl/")  # Direct download

    return direct


if __name__ == "__main__":
    # Example usage
    API_KEY = "45f996cbccd0ca51b5c3e7ec718f24a4"
    CALLBACK_URL = "https://your-callback-url.com/callback"
    file_path = "hks_output.jpg"
    direct_url = upload_tmpfile(file_path)

    try:
        result = create_pro_image_request(
            api_key=API_KEY,
            prompt="Photorealistic product shot of a brand-new HKS Brake Fluid with the exact model number AA-1332. Flawlessly isolated against a pure white seamless backdrop (high-key studio lighting). Hyperdetailed, 8k resolution, maintaining all text, branding, and logos perfectly legible and accurate. Use a macro lens, f/2.8 shallow depth of field. Lighting must emphasize texture and sharp edges. Include a **very faint, glossy surface effect below the product, not a full reflection**, for a professional look. --style raw",
            callback_url=CALLBACK_URL,
            image_urls=[direct_url]
        )

        print("Pro Image Generation Request Result:")
        print(json.dumps(result, indent=2))

    except Exception as e:
        print(f"Error: {str(e)}")