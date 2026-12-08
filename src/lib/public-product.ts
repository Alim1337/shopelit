import { eq } from "drizzle-orm";
import { products } from "@/db/schema";

// ============================================================
// PUBLIC PRODUCT SHAPE
// ============================================================
// Everything a shopper is allowed to receive about a product, whether through
// the public API or through props passed from a server component to the
// browser. This is an allow-list on purpose: a column added to `products`
// later stays private until it is listed here.
//
// Not listed (admin only): costPrice.
export const publicProductColumns = {
  id: products.id,
  name: products.name,
  slug: products.slug,
  sku: products.sku,
  description: products.description,
  richDescription: products.richDescription,
  categoryId: products.categoryId,
  brandId: products.brandId,
  status: products.status,
  price: products.price,
  compareAtPrice: products.compareAtPrice,
  discountPercentage: products.discountPercentage,
  taxRate: products.taxRate,
  stock: products.stock,
  lowStockThreshold: products.lowStockThreshold,
  allowBackorder: products.allowBackorder,
  weight: products.weight,
  weightUnit: products.weightUnit,
  dimensions: products.dimensions,
  images: products.images,
  thumbnail: products.thumbnail,
  videoUrl: products.videoUrl,
  tags: products.tags,
  colors: products.colors,
  sizes: products.sizes,
  specifications: products.specifications,
  attributes: products.attributes,
  isFeatured: products.isFeatured,
  isNewArrival: products.isNewArrival,
  isBestSeller: products.isBestSeller,
  isOnSale: products.isOnSale,
  saleStartDate: products.saleStartDate,
  saleEndDate: products.saleEndDate,
  rating: products.rating,
  reviewCount: products.reviewCount,
  soldCount: products.soldCount,
  viewCount: products.viewCount,
  metaTitle: products.metaTitle,
  metaDescription: products.metaDescription,
  publishedAt: products.publishedAt,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
};

// Only published products are visible outside the admin. Drafts, inactive and
// archived products must not be listed, opened by slug or shown as related.
export const isPublicProduct = eq(products.status, "active");
