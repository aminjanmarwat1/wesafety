import { useState, useEffect, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Eye,
  Layers,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ApiError, errorMessage } from "@/api/client";
import {
  useCourseActionsApi,
  useCourseCategoryList,
  useCourseInstructorList,
} from "@/hooks/useCourses";
import {
  CERTIFICATION_BODIES,
  formErrors,
  parseDuration,
  toPayload,
  type Course,
  type CourseLevel,
  type CourseStatus,
  type DeliveryMode,
  type CourseModule,
} from "./courseAdapters";

interface CourseFormProps {
  initialData?: Course | null | undefined;
  isEditing?: boolean;
  /** Called after a save or delete (the page goes back to the course list). */
  onDone?: () => void;
}

const BANNER_THEMES = [
  { id: "navy", label: "Executive Blue", gradient: "from-[#013565] via-[#024b8e] to-[#012242]" },
  { id: "emerald", label: "Safety Green", gradient: "from-emerald-700 via-teal-800 to-slate-900" },
  { id: "purple", label: "Tech Violet", gradient: "from-purple-800 via-indigo-900 to-slate-950" },
  { id: "amber", label: "Industrial Orange", gradient: "from-amber-600 via-orange-700 to-stone-900" },
  { id: "crimson", label: "Ruby Red", gradient: "from-rose-800 via-red-900 to-neutral-950" },
] as const;

const TEMPLATES = [
  {
    label: "NEBOSH Safety Diploma",
    title: "NEBOSH International Diploma in Occupational Health & Safety",
    category: "Health & Safety",
    level: "Advanced" as CourseLevel,
    deliveryMode: "Live Virtual Classroom" as DeliveryMode,
    duration: "10 Weeks (80 Hours)",
    price: 110000,
    originalPrice: 135000,
    commissionRate: 15,
    certificationBody: "NEBOSH UK Accredited",
    shortDescription: "Globally recognized premier qualification for senior health, safety and risk professionals.",
    description: "Designed for aspiring safety leaders and HSE managers. Deep dive into health and safety management principles, regulatory frameworks, risk assessment methodologies, occupational hygiene, and workplace welfare systems.",
    outcomes: [
      "Manage comprehensive corporate safety management frameworks",
      "Evaluate high-risk chemical, physical and psychosocial workplace hazards",
      "Advise corporate leadership on statutory compliance and disaster prevention",
    ],
  },
  {
    label: "ISO 45001 Lead Auditor",
    title: "ISO 45001:2018 Occupational Health & Safety Lead Auditor",
    category: "Environment & Quality",
    level: "Intermediate" as CourseLevel,
    deliveryMode: "Blended Hybrid" as DeliveryMode,
    duration: "5 Days (40 Hours)",
    price: 68000,
    originalPrice: 85000,
    commissionRate: 12,
    certificationBody: "ISO 45001 / IRCA Recognized",
    shortDescription: "Become an accredited Lead Auditor for international health & safety management systems.",
    description: "Master first, second, and third-party audit principles against ISO 45001:2018 standards. Gain practical audit simulation experience, non-conformance reporting, closing meeting protocols, and IRCA certification readiness.",
    outcomes: [
      "Plan, conduct, report and follow up an audit of an OH&S management system",
      "Identify non-conformances with precision and document clear root causes",
      "Lead international audit teams across industrial plants and enterprise facilities",
    ],
  },
  {
    label: "Full Stack AI Engineer",
    title: "Next.js & AI Application Architecture",
    category: "Technology",
    level: "Intermediate" as CourseLevel,
    deliveryMode: "Online Self-Paced" as DeliveryMode,
    duration: "8 Weeks (50 Hours)",
    price: 52000,
    originalPrice: 65000,
    commissionRate: 10,
    certificationBody: "TST Academy Verified",
    shortDescription: "Build LLM-powered SaaS web applications with React 19, Vector Databases and modern APIs.",
    description: "Master modern AI application development: embeddings, semantic search, vector stores (Pinecone/pgvector), LangChain agents, streaming interfaces, and production deployment on cloud infrastructure.",
    outcomes: [
      "Integrate OpenAI, Gemini and Anthropic models with streaming responses",
      "Implement Retrieval-Augmented Generation (RAG) pipelines with vector DBs",
      "Deploy scalable serverless microservices with real-time analytics",
    ],
  },
];

const BASIC_FIELDS = ["title", "code", "category", "duration", "shortDescription", "description", "language", "level", "deliveryMode", "learningOutcomes"];
const PRICING_FIELDS = ["price", "commissionRate", "loyaltyPoints", "currency"];
const CURRICULUM_FIELDS = ["modules"];

const initials = (name: string) =>
  name
    .replace(/^(Dr\.|Engr\.|Capt\. \(R\))\s*/, "")
    .split(/\s+/)
    .map((n) => n[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase() || "IN";

export function CourseForm({ initialData, isEditing = false, onDone }: CourseFormProps) {
  const categoriesQuery = useCourseCategoryList();
  const instructorsQuery = useCourseInstructorList();
  const categoryList = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const instructorList = useMemo(() => instructorsQuery.data ?? [], [instructorsQuery.data]);
  const { create, update, remove } = useCourseActionsApi();

  // Active form tab
  const [activeTab, setActiveTab] = useState("basic");

  // Basic Information
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [level, setLevel] = useState<CourseLevel>("Intermediate");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("Live Virtual Classroom");
  const [duration, setDuration] = useState("8 Weeks (60 Hours)");
  const [language, setLanguage] = useState("English & Urdu");
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [outcomeInput, setOutcomeInput] = useState("");
  const [learningOutcomes, setLearningOutcomes] = useState<string[]>([
    "Evaluate workplace hazards and implement effective risk controls",
    "Master statutory regulatory frameworks and audit compliance",
    "Formulate safety management procedures for enterprise operations",
  ]);

  // Pricing & Commissions
  const [price, setPrice] = useState<number>(65000);
  const [originalPrice, setOriginalPrice] = useState<number>(80000);
  const [commissionRate, setCommissionRate] = useState<number>(12);
  const [customLoyaltyPoints, setCustomLoyaltyPoints] = useState<number | null>(null);

  // Curriculum & Modules
  const [modules, setModules] = useState<CourseModule[]>([
    { id: "mod-1", title: "Core Principles & Regulatory Architecture", durationHours: 15, topicsCount: 6 },
    { id: "mod-2", title: "Hazard Identification, Risk Assessment & Hierarchy of Controls", durationHours: 20, topicsCount: 8 },
    { id: "mod-3", title: "Workplace Inspection Protocols & Incident Investigation", durationHours: 15, topicsCount: 6 },
    { id: "mod-4", title: "Practical Case Studies & Exam Assessment Preparation", durationHours: 10, topicsCount: 4 },
  ]);
  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [newModuleHours, setNewModuleHours] = useState(10);
  const [newModuleTopics, setNewModuleTopics] = useState(4);

  // Instructor, Media & Certification
  const [instructorId, setInstructorId] = useState<number | null>(null);
  const [certificationBody, setCertificationBody] = useState("NEBOSH UK Accredited");
  const [status, setStatus] = useState<CourseStatus>("active");
  const [featured, setFeatured] = useState(true);
  const [bannerTheme, setBannerTheme] = useState("navy");
  const [enableDigitalCertificate, setEnableDigitalCertificate] = useState(true);

  // Form handling & validation
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteCourse = async () => {
    if (!initialData) return;
    setIsDeleting(true);
    try {
      await remove(initialData.id);
      toast.success("Course deleted successfully", {
        description: `"${initialData.title}" (${initialData.code}) has been removed.`,
      });
      setShowDeleteModal(false);
      onDone?.();
    } catch (error) {
      // Courses with enrollments, orders or other history can't be deleted (409): archive instead.
      toast.error(errorMessage(error, "Couldn't delete the course."));
      setShowDeleteModal(false);
    } finally {
      setIsDeleting(false);
    }
  };

  // Initialize or populate editing state
  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title || "");
      setCode(initialData.code);
      setCategoryId(initialData.categoryId);
      setLevel(initialData.level);
      setDeliveryMode(initialData.deliveryMode);
      setDuration(initialData.duration);
      setLanguage(initialData.language || "English");
      setShortDescription(initialData.shortDescription);
      setDescription(initialData.description);
      setLearningOutcomes(initialData.learningOutcomes);
      setPrice(initialData.price || 0);
      setOriginalPrice(initialData.originalPrice ?? initialData.price ?? 0);
      setCommissionRate(initialData.commissionRate);
      setStatus(initialData.status);
      setFeatured(initialData.featured);
      setBannerTheme(initialData.bannerTheme);
      setEnableDigitalCertificate(initialData.certificate);
      setInstructorId(initialData.instructorId);
      setCertificationBody(initialData.certificationBody);
      setModules(initialData.modules);
      setCustomLoyaltyPoints(initialData.loyaltyPoints);
    } else {
      // The API assigns the next CRS-### code when this is left empty.
      setCode("");
    }
  }, [initialData]);

  // New courses default to the first category / instructor once the lists load.
  useEffect(() => {
    if (!initialData && categoryId === null && categoryList[0]) setCategoryId(categoryList[0].id);
  }, [initialData, categoryId, categoryList]);
  useEffect(() => {
    if (!initialData && instructorId === null && instructorList[0]) setInstructorId(instructorList[0].id);
  }, [initialData, instructorId, instructorList]);

  // Derived calculations
  const partnerPayout = Math.round((price * commissionRate) / 100);
  const netPlatformRevenue = Math.max(0, price - partnerPayout);
  const loyaltyPointsEarned = customLoyaltyPoints !== null ? customLoyaltyPoints : Math.round(price * 0.01);
  const totalModuleHours = modules.reduce((acc, m) => acc + (m.durationHours || 0), 0);
  const category = categoryList.find((c) => c.id === categoryId)?.name ?? initialData?.category ?? "Uncategorised";
  const instructorObj = instructorList.find((i) => i.id === instructorId);
  const instructor = instructorObj?.name ?? initialData?.instructor ?? "Unassigned";

  // Template pre-fill helper
  const applyTemplate = (tpl: (typeof TEMPLATES)[0]) => {
    setTitle(tpl.title);
    const match = categoryList.find((c) => c.name === tpl.category);
    if (match) setCategoryId(match.id);
    setLevel(tpl.level);
    setDeliveryMode(tpl.deliveryMode);
    setDuration(tpl.duration);
    setPrice(tpl.price);
    setOriginalPrice(tpl.originalPrice);
    setCommissionRate(tpl.commissionRate);
    setCertificationBody(tpl.certificationBody);
    setShortDescription(tpl.shortDescription);
    setDescription(tpl.description);
    setLearningOutcomes(tpl.outcomes);
    setErrors({});
    toast.info(`Loaded "${tpl.label}" template`, {
      description: "You can customize any fields before publishing.",
    });
  };

  // Outcome add / remove
  const handleAddOutcome = () => {
    if (!outcomeInput.trim()) return;
    setLearningOutcomes([...learningOutcomes, outcomeInput.trim()]);
    setOutcomeInput("");
  };

  const handleRemoveOutcome = (index: number) => {
    setLearningOutcomes(learningOutcomes.filter((_, i) => i !== index));
  };

  // Module add / remove
  const handleAddModule = () => {
    if (!newModuleTitle.trim()) {
      toast.error("Please provide a module title.");
      return;
    }
    const newMod: CourseModule = {
      id: `mod-${Date.now()}`,
      title: newModuleTitle.trim(),
      durationHours: Number(newModuleHours) || 10,
      topicsCount: Number(newModuleTopics) || 4,
    };
    setModules([...modules, newMod]);
    setNewModuleTitle("");
    toast.success("Module added to syllabus");
  };

  const handleRemoveModule = (id: string) => {
    if (modules.length <= 1) {
      toast.error("At least one module is required in the curriculum.");
      return;
    }
    setModules(modules.filter((m) => m.id !== id));
  };

  function showErrors(errs: Record<string, string>) {
    setErrors(errs);
    const keys = Object.keys(errs);
    if (keys.some((k) => BASIC_FIELDS.includes(k))) setActiveTab("basic");
    else if (keys.some((k) => PRICING_FIELDS.includes(k))) setActiveTab("pricing");
    else if (keys.some((k) => CURRICULUM_FIELDS.includes(k))) setActiveTab("curriculum");
    else if (keys.length) setActiveTab("instructor");
  }

  // Validation (the API checks everything again)
  function validate(nextStatus: CourseStatus) {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs["title"] = "Course title is required.";
    else if (title.trim().length < 5) errs["title"] = "Course title must be at least 5 characters.";
    if (!price || price <= 0) errs["price"] = "Valid enrollment price is required.";
    if (!categoryId) errs["category"] = "Category is required.";
    if (!duration.trim()) errs["duration"] = "Duration is required.";
    else if (!parseDuration(duration)) errs["duration"] = "Use a format like 8 Weeks (60 Hours) or 5 Days.";
    if (!shortDescription.trim()) errs["shortDescription"] = "A brief summary is required.";
    if (nextStatus === "active" && description.trim().length < 40)
      errs["description"] = "Active courses need a description of at least 40 characters.";
    showErrors(errs);
    return Object.keys(errs).length === 0;
  }

  // Submission
  async function submit(nextStatus: CourseStatus = status) {
    if (!validate(nextStatus)) {
      toast.error("Please resolve validation errors before saving.");
      return;
    }
    setSubmitting(true);
    const payload = toPayload(
      {
        title, code, categoryId, level, deliveryMode, duration, language, shortDescription,
        description, learningOutcomes, price, originalPrice, commissionRate,
        loyaltyPoints: loyaltyPointsEarned, modules, instructorId, certificationBody,
        status: nextStatus, featured, bannerTheme, certificate: enableDigitalCertificate,
      },
      isEditing ? "edit" : "create",
    );
    try {
      if (isEditing && initialData) {
        await update(initialData.id, payload);
        toast.success("Course updated successfully", {
          description: `"${title}" (${initialData.code}) has been updated.`,
        });
      } else {
        const created = await create(payload);
        toast.success(created.status === "active" ? "Course published successfully" : "Course saved as a draft", {
          description: `"${created.title}" (${created.code}) is saved in the catalog.`,
        });
      }
      onDone?.();
    } catch (error) {
      const fieldErrors = formErrors(error);
      if (fieldErrors) {
        showErrors(fieldErrors);
        toast.error(Object.values(fieldErrors)[0] ?? "Please resolve validation errors before saving.");
      } else {
        toast.error(errorMessage(error, "Couldn't save the course. Please try again."));
        if (error instanceof ApiError && error.status === 404) onDone?.();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submit();
  }

  const activeBanner = BANNER_THEMES.find((t) => t.id === bannerTheme) ?? BANNER_THEMES[0];
  const activeInstructorObj = { avatar: initials(instructor) };
  const statusChoices: CourseStatus[] = [
    "active",
    "draft",
    ...(isEditing && (initialData?.status === "active" || initialData?.status === "inactive")
      ? (["inactive"] as const)
      : []),
    ...(isEditing ? (["archived"] as const) : []),
  ];

  return (
    <div className="space-y-6 max-w-7xl pb-16">
      {/* Top Template Quick Starter Bar (Visible when creating new course) */}
      {!isEditing && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shrink-0 shadow-xs">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-foreground">Need inspiration? Quick-start from template:</p>
              <p className="text-[11px] text-muted-foreground">
                Pre-fills curriculum, pricing economics, and partner commission structures.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {TEMPLATES.map((tpl) => (
              <Button
                key={tpl.label}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyTemplate(tpl)}
                className="h-8 text-xs bg-background/80 hover:bg-background border-border/80 shadow-2xs"
              >
                {tpl.label}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid: Form Inputs (Left) & Real-time Live Preview (Right) */}
      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: The Form Controls (7 or 8 columns) */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-6">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              {/* Tab Navigation Buttons */}
              <TabsList className="grid grid-cols-4 w-full h-11 p-1 bg-muted/80 rounded-xl border border-border">
                <TabsTrigger
                  value="basic"
                  className="rounded-lg text-xs font-medium data-[state=active]:bg-card data-[state=active]:shadow-xs gap-1.5"
                >
                  <BookOpen className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">1.</span> Basics
                </TabsTrigger>
                <TabsTrigger
                  value="pricing"
                  className="rounded-lg text-xs font-medium data-[state=active]:bg-card data-[state=active]:shadow-xs gap-1.5"
                >
                  <Coins className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">2.</span> Pricing
                </TabsTrigger>
                <TabsTrigger
                  value="curriculum"
                  className="rounded-lg text-xs font-medium data-[state=active]:bg-card data-[state=active]:shadow-xs gap-1.5"
                >
                  <Layers className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">3.</span> Curriculum
                </TabsTrigger>
                <TabsTrigger
                  value="media"
                  className="rounded-lg text-xs font-medium data-[state=active]:bg-card data-[state=active]:shadow-xs gap-1.5"
                >
                  <Award className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">4.</span> Instructor
                </TabsTrigger>
              </TabsList>

              {/* ========================================================= */}
              {/* TAB 1: BASIC INFORMATION */}
              {/* ========================================================= */}
              <TabsContent value="basic" className="space-y-6 mt-4">
                <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
                  <div className="flex items-center justify-between border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
                        <BookOpen className="size-4.5" />
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-foreground">Course Overview & Classification</h3>
                        <p className="text-xs text-muted-foreground">
                          Core nomenclature, subject category, delivery format, and difficulty level.
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-xs font-mono">
                      {code || "CRS-NEW"}
                    </Badge>
                  </div>

                  <div className="space-y-4">
                    {/* Course Title */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="courseTitle" className="text-xs font-medium">
                          Course Title <span className="text-destructive">*</span>
                        </Label>
                        <span className="text-[11px] text-muted-foreground">{title.length}/100 chars</span>
                      </div>
                      <Input
                        id="courseTitle"
                        placeholder="e.g. NEBOSH International General Certificate in Occupational Safety"
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value);
                          if (errors["title"]) setErrors({ ...errors, title: "" });
                        }}
                        className="h-10 text-sm font-medium"
                      />
                      {errors["title"] && <p className="text-xs text-destructive">{errors["title"]}</p>}
                    </div>

                    {/* Category & Course Code */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="category" className="text-xs font-medium">
                          Course Category <span className="text-destructive">*</span>
                        </Label>
                        <Select
                          value={categoryId ? String(categoryId) : ""}
                          onValueChange={(v) => {
                            // Radix fires "" while options load inside a form; ignore it.
                            if (!v) return;
                            setCategoryId(Number(v));
                            if (errors["category"]) setErrors({ ...errors, category: "" });
                          }}
                        >
                          <SelectTrigger id="category" className="h-10">
                            <SelectValue placeholder={categoriesQuery.loading ? "Loading…" : "Select category"} />
                          </SelectTrigger>
                          <SelectContent>
                            {categoryList.map((cat) => (
                              <SelectItem key={cat.id} value={String(cat.id)}>
                                {cat.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {errors["category"] && <p className="text-xs text-destructive">{errors["category"]}</p>}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="courseCode" className="text-xs font-medium">
                          Course Code / SKU
                        </Label>
                        <Input
                          id="courseCode"
                          placeholder="Leave empty to auto-assign (CRS-###)"
                          value={code}
                          onChange={(e) => {
                            setCode(e.target.value.toUpperCase());
                            if (errors["code"]) setErrors({ ...errors, code: "" });
                          }}
                          disabled={isEditing}
                          title={isEditing ? "The course code can't be changed once the course exists." : undefined}
                          className="h-10 font-mono text-xs"
                        />
                        {errors["code"] && <p className="text-xs text-destructive">{errors["code"]}</p>}
                      </div>
                    </div>

                    {/* Level & Delivery Mode */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="level" className="text-xs font-medium">
                          Target Level
                        </Label>
                        <Select value={level} onValueChange={(val: any) => setLevel(val)}>
                          <SelectTrigger id="level" className="h-10">
                            <SelectValue placeholder="Select level" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Beginner">Beginner (Foundational)</SelectItem>
                            <SelectItem value="Intermediate">Intermediate (Practitioner)</SelectItem>
                            <SelectItem value="Advanced">Advanced (Expert / Leadership)</SelectItem>
                            <SelectItem value="All Levels">All Levels Welcome</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="deliveryMode" className="text-xs font-medium">
                          Delivery Mode
                        </Label>
                        <Select value={deliveryMode} onValueChange={(val: any) => setDeliveryMode(val)}>
                          <SelectTrigger id="deliveryMode" className="h-10">
                            <SelectValue placeholder="Select delivery mode" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Live Virtual Classroom">Live Virtual Classroom (Interactive)</SelectItem>
                            <SelectItem value="Online Self-Paced">Online Self-Paced (Pre-recorded)</SelectItem>
                            <SelectItem value="Blended Hybrid">Blended Hybrid (Virtual + In-person)</SelectItem>
                            <SelectItem value="In-Person Workshop">In-Person Workshop / Campus</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Duration & Language */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="duration" className="text-xs font-medium">
                          Course Duration <span className="text-destructive">*</span>
                        </Label>
                        <Input
                          id="duration"
                          placeholder="e.g. 8 Weeks (60 Hours)"
                          value={duration}
                          onChange={(e) => {
                            setDuration(e.target.value);
                            if (errors["duration"]) setErrors({ ...errors, duration: "" });
                          }}
                          className="h-10"
                        />
                        {errors["duration"] && <p className="text-xs text-destructive">{errors["duration"]}</p>}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="language" className="text-xs font-medium">
                          Instruction Language
                        </Label>
                        <Select value={language} onValueChange={setLanguage}>
                          <SelectTrigger id="language" className="h-10">
                            <SelectValue placeholder="Select language" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="English & Urdu">Bilingual (English & Urdu)</SelectItem>
                            <SelectItem value="English">English Only</SelectItem>
                            <SelectItem value="Urdu">Urdu Only</SelectItem>
                            <SelectItem value="Arabic">Arabic</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Short Description */}
                    <div className="space-y-1.5">
                      <Label htmlFor="shortDescription" className="text-xs font-medium">
                        Short Summary / Catchy Pitch <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="shortDescription"
                        placeholder="One-liner highlighted on student catalog cards and affiliate marketing links"
                        value={shortDescription}
                        onChange={(e) => {
                          setShortDescription(e.target.value);
                          if (errors["shortDescription"]) setErrors({ ...errors, shortDescription: "" });
                        }}
                        className="h-10"
                      />
                      {errors["shortDescription"] && (
                        <p className="text-xs text-destructive">{errors["shortDescription"]}</p>
                      )}
                    </div>

                    {/* Full Description */}
                    <div className="space-y-1.5">
                      <Label htmlFor="description" className="text-xs font-medium">
                        Detailed Syllabus Overview & Prerequisites
                      </Label>
                      <Textarea
                        id="description"
                        rows={3}
                        placeholder="Comprehensive description of the curriculum, targeted cohort, and prerequisites..."
                        value={description}
                        onChange={(e) => {
                          setDescription(e.target.value);
                          if (errors["description"]) setErrors({ ...errors, description: "" });
                        }}
                        className="text-sm leading-relaxed"
                      />
                      {errors["description"] && (
                        <p className="text-xs text-destructive">{errors["description"]}</p>
                      )}
                    </div>

                    {/* Learning Outcomes Tag Builder */}
                    <div className="space-y-2 pt-2 border-t border-border">
                      <Label className="text-xs font-medium flex items-center justify-between">
                        <span>Key Learning Outcomes</span>
                        <span className="text-[11px] text-muted-foreground">{learningOutcomes.length} outcomes</span>
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          placeholder="e.g. Conduct industrial risk assessments complying with ISO standards..."
                          value={outcomeInput}
                          onChange={(e) => setOutcomeInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddOutcome();
                            }
                          }}
                          className="h-9 text-xs"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={handleAddOutcome}
                          className="h-9 text-xs shrink-0"
                        >
                          <Plus className="size-3.5 mr-1" />
                          Add
                        </Button>
                      </div>
                      <div className="space-y-1.5 pt-1">
                        {learningOutcomes.map((outcome, idx) => (
                          <div
                            key={idx}
                            className="flex items-start justify-between gap-2 p-2 rounded-lg bg-muted/50 border border-border text-xs group"
                          >
                            <span className="flex items-start gap-2 text-foreground">
                              <CheckCircle2 className="size-3.5 text-success shrink-0 mt-0.5" />
                              <span>{outcome}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveOutcome(idx)}
                              className="text-muted-foreground hover:text-destructive opacity-80 group-hover:opacity-100 transition-opacity"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={() => setActiveTab("pricing")}
                    className="h-9 text-xs gap-1.5"
                  >
                    Proceed to Pricing & Commission
                    <Coins className="size-3.5" />
                  </Button>
                </div>
              </TabsContent>

              {/* ========================================================= */}
              {/* TAB 2: PRICING & COMMISSIONS */}
              {/* ========================================================= */}
              <TabsContent value="pricing" className="space-y-6 mt-4">
                <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
                  <div className="flex items-center gap-3 border-b border-border pb-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
                      <Coins className="size-4.5" />
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-foreground">Course Pricing & Partner Economics</h3>
                      <p className="text-xs text-muted-foreground">
                        Configure student enrollment fees, promotional discounts, and affiliate commission percentages.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    {/* Enrollment Price */}
                    <div className="space-y-1.5">
                      <Label htmlFor="price" className="text-xs font-medium">
                        Student Fee / Enrollment Price (PKR) <span className="text-destructive">*</span>
                      </Label>
                      <div className="relative">
                        <Input
                          id="price"
                          type="number"
                          min={0}
                          step={500}
                          value={price}
                          onChange={(e) => {
                            setPrice(Number(e.target.value));
                            if (errors["price"]) setErrors({ ...errors, price: "" });
                          }}
                          className="h-10 text-base font-semibold"
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                          PKR
                        </span>
                      </div>
                      {errors["price"] && <p className="text-xs text-destructive">{errors["price"]}</p>}
                    </div>

                    {/* Original / Strike-through Price */}
                    <div className="space-y-1.5">
                      <Label htmlFor="originalPrice" className="text-xs font-medium">
                        Regular Price (Pre-discount strikethrough)
                      </Label>
                      <div className="relative">
                        <Input
                          id="originalPrice"
                          type="number"
                          min={0}
                          step={500}
                          value={originalPrice}
                          onChange={(e) => setOriginalPrice(Number(e.target.value))}
                          className="h-10"
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                          PKR
                        </span>
                      </div>
                      {originalPrice > price && (
                        <p className="text-[11px] text-success font-medium">
                          {Math.round(((originalPrice - price) / originalPrice) * 100)}% Discount advertised to learners
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Partner Commission Rate Slider */}
                  <div className="space-y-4 pt-4 border-t border-border">
                    <div className="flex items-center justify-between">
                      <div>
                        <Label className="text-sm font-semibold text-foreground">
                          Partner / Affiliate Commission Rate
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Percentage of course fee credited to the referral partner upon student checkout.
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-2xl font-bold text-primary font-mono">{commissionRate}%</span>
                        <p className="text-xs font-medium text-muted-foreground">
                          = {partnerPayout.toLocaleString()} PKR / sale
                        </p>
                      </div>
                    </div>

                    <div className="pt-2">
                      <Slider
                        value={[commissionRate]}
                        onValueChange={(val) => setCommissionRate(val[0] ?? commissionRate)}
                        min={0}
                        max={30}
                        step={1}
                        className="cursor-pointer"
                      />
                    </div>

                    {/* Quick rate presets */}
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-xs text-muted-foreground mr-1">Presets:</span>
                      {[5, 8, 10, 12, 15, 20].map((rate) => (
                        <Button
                          key={rate}
                          type="button"
                          variant={commissionRate === rate ? "default" : "outline"}
                          size="sm"
                          onClick={() => setCommissionRate(rate)}
                          className="h-7 px-2.5 text-xs font-mono"
                        >
                          {rate}%
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Live Financial Breakdown Box */}
                  <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Transaction Unit Economics Simulation
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-lg bg-card p-3 border border-border">
                        <span className="text-[11px] text-muted-foreground">Student Invoiced</span>
                        <p className="text-base font-bold text-foreground mt-0.5">
                          {price.toLocaleString()} PKR
                        </p>
                      </div>
                      <div className="rounded-lg bg-card p-3 border border-border">
                        <span className="text-[11px] text-primary font-medium">Partner Commission</span>
                        <p className="text-base font-bold text-primary mt-0.5">
                          {partnerPayout.toLocaleString()} PKR
                        </p>
                      </div>
                      <div className="rounded-lg bg-card p-3 border border-border">
                        <span className="text-[11px] text-muted-foreground">Platform Net Revenue</span>
                        <p className="text-base font-bold text-foreground mt-0.5">
                          {netPlatformRevenue.toLocaleString()} PKR
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Loyalty Points Configuration */}
                  <div className="space-y-3 pt-4 border-t border-border">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label className="text-xs font-medium">Student Loyalty Points Reward</Label>
                        <p className="text-xs text-muted-foreground">
                          Points credited to student's digital wallet upon course completion.
                        </p>
                      </div>
                      <Badge variant="secondary" className="font-mono text-xs">
                        +{loyaltyPointsEarned} TST Points
                      </Badge>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="relative">
                        <Input
                          type="number"
                          placeholder={`Default: ${Math.round(price * 0.01)} points`}
                          value={customLoyaltyPoints !== null ? customLoyaltyPoints : ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomLoyaltyPoints(val === "" ? null : Number(val));
                          }}
                          className="h-10 text-xs"
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                          Points
                        </span>
                      </div>
                      <div className="flex items-center text-xs text-muted-foreground">
                        Standard rule: 1 point per 100 PKR (1% cash-back value).
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveTab("basic")}
                    className="h-9 text-xs"
                  >
                    Back to Basics
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setActiveTab("curriculum")}
                    className="h-9 text-xs gap-1.5"
                  >
                    Proceed to Curriculum
                    <Layers className="size-3.5" />
                  </Button>
                </div>
              </TabsContent>

              {/* ========================================================= */}
              {/* TAB 3: CURRICULUM & MODULES */}
              {/* ========================================================= */}
              <TabsContent value="curriculum" className="space-y-6 mt-4">
                <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
                  <div className="flex items-center justify-between border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
                        <Layers className="size-4.5" />
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-foreground">Syllabus & Module Hierarchy</h3>
                        <p className="text-xs text-muted-foreground">
                          Structure course modules, study hours, and lesson segments for students.
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-semibold text-foreground">{modules.length} Modules</span>
                      <p className="text-[11px] text-muted-foreground">{totalModuleHours} Total Contact Hours</p>
                    </div>
                  </div>

                  {/* Modules List */}
                  <div className="space-y-3">
                    {modules.map((mod, index) => (
                      <div
                        key={mod.id}
                        className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-muted/20 hover:bg-muted/40 transition-colors gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="grid size-7 place-items-center rounded-lg bg-secondary text-secondary-foreground font-mono text-xs font-bold shrink-0">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{mod.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {mod.durationHours} Hours · {mod.topicsCount} Topics & Case Studies
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[11px] font-mono">
                            {mod.durationHours}h
                          </Badge>
                          <button
                            type="button"
                            onClick={() => handleRemoveModule(mod.id)}
                            className="p-1 text-muted-foreground hover:text-destructive transition-colors rounded"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add Module Inline Subform */}
                  <div className="rounded-xl border border-dashed border-border p-4 bg-surface/40 space-y-3">
                    <p className="text-xs font-semibold text-foreground">Add New Curriculum Module</p>
                    <div className="grid gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-6 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Module Title</Label>
                        <Input
                          placeholder="e.g. Workplace Emergency Planning & Risk Mitigation"
                          value={newModuleTitle}
                          onChange={(e) => setNewModuleTitle(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Hours</Label>
                        <Input
                          type="number"
                          min={1}
                          value={newModuleHours}
                          onChange={(e) => setNewModuleHours(Number(e.target.value))}
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Topics Count</Label>
                        <Input
                          type="number"
                          min={1}
                          value={newModuleTopics}
                          onChange={(e) => setNewModuleTopics(Number(e.target.value))}
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={handleAddModule}
                        className="h-8 text-xs gap-1.5"
                      >
                        <Plus className="size-3.5" />
                        Add Module to Curriculum
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveTab("pricing")}
                    className="h-9 text-xs"
                  >
                    Back to Pricing
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setActiveTab("media")}
                    className="h-9 text-xs gap-1.5"
                  >
                    Proceed to Instructor & Accreditation
                    <Award className="size-3.5" />
                  </Button>
                </div>
              </TabsContent>

              {/* ========================================================= */}
              {/* TAB 4: INSTRUCTOR, MEDIA & ACCREDITATION */}
              {/* ========================================================= */}
              <TabsContent value="media" className="space-y-6 mt-4">
                <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
                  <div className="flex items-center gap-3 border-b border-border pb-4">
                    <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
                      <Award className="size-4.5" />
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-foreground">
                        Instructor, Media & Digital Credentials
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Lead trainer assignment, accreditation body endorsement, and digital certificate verification.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    {/* Primary Instructor */}
                    <div className="space-y-1.5">
                      <Label htmlFor="instructor" className="text-xs font-medium">
                        Lead Instructor / Trainer
                      </Label>
                      <Select
                        value={instructorId ? String(instructorId) : ""}
                        onValueChange={(v) => v && setInstructorId(Number(v))}
                      >
                        <SelectTrigger id="instructor" className="h-10">
                          <SelectValue placeholder={instructorsQuery.loading ? "Loading…" : "Select instructor"} />
                        </SelectTrigger>
                        <SelectContent>
                          {instructorList.map((inst) => (
                            <SelectItem key={inst.id} value={String(inst.id)}>
                              {inst.name}
                              {inst.title ? ` — ${inst.title}` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors["instructor"] && <p className="text-xs text-destructive">{errors["instructor"]}</p>}
                    </div>

                    {/* Accreditation Body */}
                    <div className="space-y-1.5">
                      <Label htmlFor="certificationBody" className="text-xs font-medium">
                        Accreditation & Certification Body
                      </Label>
                      <Select value={certificationBody} onValueChange={setCertificationBody}>
                        <SelectTrigger id="certificationBody" className="h-10">
                          <SelectValue placeholder="Select certification" />
                        </SelectTrigger>
                        <SelectContent>
                          {CERTIFICATION_BODIES.map((cert) => (
                            <SelectItem key={cert} value={cert}>
                              {cert}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Banner Theme Selection */}
                  <div className="space-y-2 pt-2">
                    <Label className="text-xs font-medium">Course Visual Theme / Banner Gradient</Label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      {BANNER_THEMES.map((theme) => (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => setBannerTheme(theme.id)}
                          className={`h-14 rounded-xl bg-gradient-to-r ${theme.gradient} p-2 text-left relative overflow-hidden transition-all border ${
                            bannerTheme === theme.id
                              ? "ring-2 ring-primary ring-offset-2 border-transparent scale-[1.02]"
                              : "border-border/30 opacity-85 hover:opacity-100"
                          }`}
                        >
                          <span className="block text-[11px] font-semibold text-white truncate drop-shadow-xs">
                            {theme.label}
                          </span>
                          {bannerTheme === theme.id && (
                            <span className="absolute bottom-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-white text-primary text-[10px]">
                              ✓
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Digital Certificate & Featured Flags */}
                  <div className="space-y-4 pt-4 border-t border-border">
                    <div className="flex items-center justify-between rounded-xl border border-border p-3.5 bg-muted/30">
                      <div className="space-y-0.5">
                        <Label htmlFor="certToggle" className="text-xs font-semibold cursor-pointer">
                          Issue Verifiable Digital Certificate
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          Generates an authenticated digital certificate with verifiable QR code upon completion.
                        </p>
                      </div>
                      <Switch
                        id="certToggle"
                        checked={enableDigitalCertificate}
                        onCheckedChange={setEnableDigitalCertificate}
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-border p-3.5 bg-muted/30">
                      <div className="space-y-0.5">
                        <Label htmlFor="featuredToggle" className="text-xs font-semibold cursor-pointer">
                          Feature Course on Partner Dashboard Top Picks
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          Displays with highlighted commission badge on affiliate partner login portals.
                        </p>
                      </div>
                      <Switch
                        id="featuredToggle"
                        checked={featured}
                        onCheckedChange={setFeatured}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveTab("curriculum")}
                    className="h-9 text-xs"
                  >
                    Back to Curriculum
                  </Button>
                </div>
              </TabsContent>
            </Tabs>
          </div>

          {/* RIGHT COLUMN: Real-Time Live Catalog Card & Publishing Actions (4 or 5 columns) */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-6 sticky top-4">
            {/* Publishing Status Card */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Publishing State
                </span>
                <StatusBadge status={status} />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-medium">Catalog Visibility</Label>
                <div
                  className="grid gap-1.5 p-1 bg-muted rounded-lg"
                  style={{ gridTemplateColumns: `repeat(${statusChoices.length}, minmax(0, 1fr))` }}
                >
                  {statusChoices.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStatus(s)}
                      className={`py-1.5 text-xs font-medium rounded-md capitalize transition-all ${
                        status === s
                          ? "bg-card text-foreground shadow-xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-2">
                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 text-sm font-semibold gap-2 shadow-xs"
                >
                  {submitting ? (
                    "Processing…"
                  ) : isEditing ? (
                    <>
                      <Check className="size-4" />
                      Save Course Changes
                    </>
                  ) : status === "active" ? (
                    <>
                      <CheckCircle2 className="size-4" />
                      Publish Course to Catalog
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="size-4" />
                      Save Course
                    </>
                  )}
                </Button>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setStatus("draft");
                      void submit("draft");
                    }}
                    disabled={submitting}
                    className="flex-1 h-9 text-xs gap-1.5"
                  >
                    <Save className="size-3.5" />
                    Save as Draft
                  </Button>
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="h-9 px-3 text-xs text-muted-foreground"
                  >
                    <Link to="/courses" onClick={() => onDone?.()}>
                      Cancel
                    </Link>
                  </Button>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowDeleteModal(true)}
                      className="w-full h-9 text-xs text-destructive hover:bg-destructive-soft hover:text-destructive border-destructive/30 gap-1.5"
                    >
                      <Trash2 className="size-3.5" />
                      Delete Course
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* REAL-TIME PREVIEW CARD (Student & Partner View) */}
            <div className="rounded-xl border border-border bg-card overflow-hidden shadow-elevated">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-muted/40">
                <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Eye className="size-3.5 text-primary" />
                  Live Catalogue Preview
                </span>
                <span className="text-[10px] font-mono bg-primary-soft text-primary px-1.5 py-0.5 rounded">
                  Partner View
                </span>
              </div>

              {/* Course Card Banner */}
              <div className={`h-36 bg-gradient-to-br ${activeBanner.gradient} p-4 flex flex-col justify-between text-white relative`}>
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-white/20 hover:bg-white/30 text-white text-[10px] backdrop-blur-xs border-0 font-medium">
                    {category}
                  </Badge>
                  <Badge className="bg-black/30 text-white text-[10px] backdrop-blur-xs border-0 font-mono">
                    {level}
                  </Badge>
                </div>

                <div>
                  <span className="text-[11px] font-mono text-white/80 block uppercase tracking-wider">
                    {code || "CRS-NEW"}
                  </span>
                  <h4 className="text-sm font-bold text-white line-clamp-2 drop-shadow-xs leading-snug">
                    {title || "Untitled Course Offering"}
                  </h4>
                </div>
              </div>

              {/* Card Body */}
              <div className="p-4 space-y-3.5">
                {/* Short pitch */}
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {shortDescription || "Provide a concise summary describing the course curriculum and skills gained."}
                </p>

                {/* Details pills */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 text-[11px] bg-muted/60 px-2 py-0.5 rounded">
                    <Clock className="size-3 text-muted-foreground" />
                    {duration}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] bg-muted/60 px-2 py-0.5 rounded">
                    <Video className="size-3 text-muted-foreground" />
                    {deliveryMode}
                  </span>
                </div>

                {/* Instructor & Accreditation */}
                <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="grid size-7 place-items-center rounded-full bg-primary/10 text-primary font-bold text-[10px] shrink-0">
                      {activeInstructorObj.avatar}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">{instructor}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{certificationBody}</p>
                    </div>
                  </div>
                </div>

                {/* Partner Commission Highlight Banner */}
                <div className="rounded-lg bg-primary/5 border border-primary/20 p-2.5 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-semibold text-primary block uppercase tracking-wider">
                      Partner Commission ({commissionRate}%)
                    </span>
                    <span className="text-sm font-bold text-foreground">
                      {partnerPayout.toLocaleString()} PKR <span className="text-[10px] font-normal text-muted-foreground">/ sale</span>
                    </span>
                  </div>
                  <Badge className="bg-primary text-primary-foreground text-[10px] font-mono shadow-2xs">
                    +{loyaltyPointsEarned} Pts
                  </Badge>
                </div>

                {/* Pricing row */}
                <div className="flex items-baseline justify-between pt-1">
                  <div>
                    <span className="text-lg font-bold text-foreground">
                      {price.toLocaleString()} PKR
                    </span>
                    {originalPrice > price && (
                      <span className="text-xs text-muted-foreground line-through ml-2">
                        {originalPrice.toLocaleString()} PKR
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground font-medium">
                    {modules.length} Modules
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Delete Course Confirmation Dialog */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="gap-2">
            <div className="flex items-center gap-2.5 text-destructive">
              <span className="grid size-9 place-items-center rounded-lg bg-destructive-soft">
                <AlertTriangle className="size-5" />
              </span>
              <DialogTitle className="text-base">Delete Course Offering</DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Are you sure you want to permanently delete{" "}
              <strong className="text-foreground font-semibold">"{initialData?.title}"</strong> ({initialData?.code})?
              Only courses without enrollments, orders or other history can be deleted — archive the others instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowDeleteModal(false)}
              disabled={isDeleting}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void handleDeleteCourse()}
              disabled={isDeleting}
              className="text-xs gap-1.5"
            >
              <Trash2 className="size-3.5" />
              {isDeleting ? "Deleting…" : "Yes, Delete Course"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
