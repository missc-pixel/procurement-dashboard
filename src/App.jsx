import React, { useState, useEffect } from 'react';
import { ArrowUpRight, Plus, ArrowDown, X, Mail, Sparkles, Loader2 } from 'lucide-react';

// --- FIREBASE IMPORTS ---
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken } from 'firebase/auth';
import { getFirestore, collection, onSnapshot, addDoc, updateDoc, doc } from 'firebase/firestore';

// --- FIREBASE CONFIGURATION ---
const firebaseConfig = {
  apiKey: "AIzaSyA1_L1MDFD8UVCXNxGV_mn91VCx_07CovM",
  authDomain: "vendor-procurement-d902a.firebaseapp.com",
  projectId: "vendor-procurement-d902a",
  storageBucket: "vendor-procurement-d902a.firebasestorage.app",
  messagingSenderId: "726477774561",
  appId: "1:726477774561:web:3b00834fd4c15f5bc861a0"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Safe fallback for local VS Code testing vs Web environments
const appId = typeof __app_id !== 'undefined' ? __app_id : 'procurement-local';

// --- API CONFIGURATION (GEMINI) ---
const apiKey = ""; // Add your Gemini API key here if you want AI features!

// --- HELPER: GEMINI API CALL WITH RETRY ---
const generateContent = async (prompt) => {
  if (!apiKey) return "AI API Key missing. Please add it to your code.";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;
  const payload = { contents: [{ parts: [{ text: prompt }] }] };
  
  let retries = 5;
  let delay = 1000;
  
  while (retries > 0) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (data.error) throw new Error(data.error.message);
      return data.candidates[0].content.parts[0].text.trim();
    } catch (error) {
      retries--;
      if (retries === 0) return "Failed to generate content. Please try again later.";
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
};

const pipelineStagesConfig = [
  { name: 'Vendor onboarding', color: 'bg-blue-500', barWidth: 'w-1/3' },
  { name: 'RFQ / quotation', color: 'bg-emerald-500', barWidth: 'w-1/2' },
  { name: 'PO creation', color: 'bg-amber-500', barWidth: 'w-3/4' },
  { name: 'Approval & dispatch', color: 'bg-indigo-500', barWidth: 'w-1/3' },
  { name: 'Invoice & payment', color: 'bg-orange-500', barWidth: 'w-1/4' }
];

const catalogItems = [
  'Dell Laptops', 'Monitors (24 inch)', 'Cisco Network Switch', 
  'Printer Ink Cartridges', 'A4 Paper Boxes', 'Deep Cleaning Services', 
  'Delivery SLA (Monthly)', 'Ergonomic Office Chairs', 'Standing Desks'
];

export default function App() {
  // --- STATE ---
  const [user, setUser] = useState(null);
  const [currentRole, setCurrentRole] = useState('Admin');
  
  // Data State (Starts empty, fills from Firebase)
  const [vendors, setVendors] = useState([]);
  const [pos, setPos] = useState([]);
  const [activities, setActivities] = useState([]);
  
  const [activeStage, setActiveStage] = useState(null); 

  // Modal States
  const [showPOModal, setShowPOModal] = useState(false);
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [isSuggestingCategory, setIsSuggestingCategory] = useState(false);
  const [emailModalConfig, setEmailModalConfig] = useState({ isOpen: false, po: null, content: '', isLoading: false });
  const [newPO, setNewPO] = useState({ vendor: '', amount: '', item: '', quantity: '1', status: 'Draft' });
  const [newVendor, setNewVendor] = useState({ name: '', category: '', status: 'Onboarding' });

  const [approvalConfig, setApprovalConfig] = useState({ isOpen: false, type: '', id: '', firebaseId: '', targetStatus: '' });
  const [selectedApprover, setSelectedApprover] = useState('Me');
  const [approversList, setApproversList] = useState(['Me', 'Anita S. (Legal)', 'Ramesh K. (Finance)', 'Sarah J. (Operations)']);
  const [customApprover, setCustomApprover] = useState('');

  // Status Color Maps
  const vendorColorMap = {
    'Onboarding': 'bg-blue-100 text-blue-700',
    'Active': 'bg-emerald-100 text-emerald-700',
    'In review': 'bg-amber-100 text-amber-700',
    'Pending docs': 'bg-gray-100 text-gray-700'
  };

  const poColorMap = {
    'Draft': 'bg-gray-100 text-gray-700',
    'Pending': 'bg-amber-100 text-amber-700',
    'In review': 'bg-blue-100 text-blue-700',
    'Approved': 'bg-emerald-100 text-emerald-700',
    'Paid': 'bg-purple-100 text-purple-700'
  };

  // --- FIREBASE INITIALIZATION & LISTENERS ---
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error("Auth Error:", err);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return; // Wait until authenticated
    
    // Connect to Collections
    const vendorsRef = collection(db, 'artifacts', appId, 'public', 'data', 'vendors');
    const posRef = collection(db, 'artifacts', appId, 'public', 'data', 'pos');
    const activitiesRef = collection(db, 'artifacts', appId, 'public', 'data', 'activities');

    // Real-time listener for Vendors
    const unsubVendors = onSnapshot(vendorsRef, (snap) => {
      const vData = snap.docs.map(doc => ({ ...doc.data(), firebaseId: doc.id }));
      // Sort newest first
      vData.sort((a, b) => b.createdAt - a.createdAt);
      setVendors(vData);
    }, (err) => console.error(err));

    // Real-time listener for POs
    const unsubPOs = onSnapshot(posRef, (snap) => {
      const pData = snap.docs.map(doc => ({ ...doc.data(), firebaseId: doc.id }));
      // Sort by PO ID descending
      pData.sort((a, b) => b.id.localeCompare(a.id));
      setPos(pData);
    }, (err) => console.error(err));

    // Real-time listener for Activities
    const unsubActivities = onSnapshot(activitiesRef, (snap) => {
      const aData = snap.docs.map(doc => ({ ...doc.data(), firebaseId: doc.id }));
      // Sort chronologically and keep top 5
      aData.sort((a, b) => b.timestamp - a.timestamp);
      setActivities(aData.slice(0, 5));
    }, (err) => console.error(err));

    // Cleanup listeners when component unmounts
    return () => {
      unsubVendors();
      unsubPOs();
      unsubActivities();
    };
  }, [user]);

  // --- DYNAMIC METRICS CALCULATION ---
  const metrics = [
    { id: 'vendors', title: 'Active vendors', value: vendors.filter(v => v.status === 'Active').length, subtext: 'Total across network' },
    { id: 'pos', title: 'Open POs', value: pos.filter(p => !['Paid', 'Approved'].includes(p.status)).length, subtext: 'Require processing' },
    { id: 'approvals', title: 'Pending approvals', value: pos.filter(p => p.status === 'In review').length, subtext: 'Awaiting HOD review' },
    { id: 'total', title: 'Total POs Generated', value: pos.length, subtext: 'Lifetime history' }
  ];

  // --- STAGE COUNTS & FILTERS ---
  const getStageCount = (stageName) => {
    switch(stageName) {
      case 'Vendor onboarding': return vendors.filter(v => ['Onboarding', 'Pending docs'].includes(v.status)).length;
      case 'RFQ / quotation': return vendors.filter(v => ['In review'].includes(v.status)).length;
      case 'PO creation': return pos.filter(p => ['Draft', 'Pending'].includes(p.status)).length;
      case 'Approval & dispatch': return pos.filter(p => ['In review'].includes(p.status)).length;
      case 'Invoice & payment': return pos.filter(p => ['Approved', 'Paid'].includes(p.status)).length;
      default: return 0;
    }
  };

  const displayVendors = activeStage ? vendors.filter(v => {
    switch(activeStage) {
      case 'Vendor onboarding': return ['Onboarding', 'Pending docs'].includes(v.status);
      case 'RFQ / quotation': return ['In review'].includes(v.status);
      default: return false; 
    }
  }) : vendors;

  const displayPOs = activeStage ? pos.filter(p => {
    switch(activeStage) {
      case 'PO creation': return ['Draft', 'Pending'].includes(p.status);
      case 'Approval & dispatch': return ['In review'].includes(p.status);
      case 'Invoice & payment': return ['Approved', 'Paid'].includes(p.status);
      default: return false; 
    }
  }) : pos;

  const canAddVendor = currentRole === 'Admin' || currentRole === 'Production';
  const canCreatePO = currentRole === 'Admin' || currentRole === 'Finance';

  // --- CORE FIREBASE WRITERS ---
  const logActivity = async (text, dotColor) => {
    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'activities'), {
      text, time: 'Just now', dotColor, timestamp: Date.now()
    });
  };

  const applyVendorStatusChange = async (firebaseId, vendorName, newStatus, approverName) => {
    const updateData = { status: newStatus, statusColor: vendorColorMap[newStatus] };
    if (approverName) updateData.approvedBy = approverName;
    
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'vendors', firebaseId), updateData);
    await logActivity(`${vendorName} status updated to ${newStatus}${approverName ? ` by ${approverName}` : ''}`, approverName ? 'bg-emerald-500' : 'bg-indigo-500');
  };

  const handleUpdateVendorStatus = (firebaseId, vendorName, newStatus) => {
    if (newStatus === 'Active') {
      setApprovalConfig({ isOpen: true, type: 'vendor', id: vendorName, firebaseId, targetStatus: newStatus });
      return;
    }
    applyVendorStatusChange(firebaseId, vendorName, newStatus, null);
  };

  const applyPOStatusChange = async (firebaseId, poId, newStatus, approverName) => {
    const updateData = { status: newStatus, statusColor: poColorMap[newStatus] };
    if (approverName && newStatus !== 'Paid') updateData.approvedBy = approverName;

    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'pos', firebaseId), updateData);
    await logActivity(
      newStatus === 'Paid' ? `Payment processed for ${poId}` : `${poId} marked as ${newStatus}${approverName ? ` by ${approverName}` : ''}`,
      newStatus === 'Paid' ? 'bg-purple-500' : (newStatus === 'Approved' ? 'bg-emerald-500' : 'bg-indigo-500')
    );
  };

  const handleUpdatePOStatus = (firebaseId, poId, newStatus) => {
    if (newStatus === 'Approved') {
      setApprovalConfig({ isOpen: true, type: 'po', id: poId, firebaseId, targetStatus: newStatus });
      return;
    }
    applyPOStatusChange(firebaseId, poId, newStatus, null);
  };

  const confirmApproval = async (e) => {
    e.preventDefault();
    let finalApprover = selectedApprover === 'Me' ? (currentRole === 'Admin' ? 'Admin' : currentRole) : selectedApprover;
    if (selectedApprover === 'other') {
      if (!customApprover.trim()) return;
      finalApprover = customApprover.trim();
      if (!approversList.includes(finalApprover)) setApproversList([...approversList, finalApprover]); 
    }

    if (approvalConfig.type === 'vendor') {
      await applyVendorStatusChange(approvalConfig.firebaseId, approvalConfig.id, approvalConfig.targetStatus, finalApprover);
    } else if (approvalConfig.type === 'po') {
      await applyPOStatusChange(approvalConfig.firebaseId, approvalConfig.id, approvalConfig.targetStatus, finalApprover);
    }
    
    setApprovalConfig({ isOpen: false, type: '', id: '', firebaseId: '', targetStatus: '' });
    setSelectedApprover('Me'); setCustomApprover(''); 
  };

  const handleAddPO = async (e) => {
    e.preventDefault();
    if (!newPO.vendor || !newPO.amount || !newPO.item) return;

    // Generate smart PO ID
    const nextIdNum = pos.length > 0 ? parseInt(pos[0].id.split('-')[2]) + 1 : 800;
    const newId = `PO-2024-0${nextIdNum}`;

    const poEntry = {
      id: newId,
      vendor: newPO.vendor,
      amount: `₹${Number(newPO.amount).toLocaleString('en-IN')}`,
      items: `${newPO.item} (Qty: ${newPO.quantity})`,
      status: newPO.status,
      statusColor: poColorMap[newPO.status] || poColorMap['Draft'],
      createdAt: Date.now()
    };

    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'pos'), poEntry);
    await logActivity(`${newId} created for ${newPO.vendor} (${poEntry.amount})`, 'bg-amber-500');
    
    setShowPOModal(false);
    setNewPO({ vendor: '', amount: '', item: '', quantity: '1', status: 'Draft' });
  };

  const handleAddVendor = async (e) => {
    e.preventDefault();
    if (!newVendor.name || !newVendor.category) return;

    const vendorEntry = {
      initials: newVendor.name.substring(0, 2).toUpperCase(),
      name: newVendor.name,
      category: newVendor.category,
      status: newVendor.status,
      statusColor: vendorColorMap[newVendor.status] || vendorColorMap['Onboarding'],
      avatarColor: 'bg-indigo-50 text-indigo-600',
      createdAt: Date.now()
    };

    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'vendors'), vendorEntry);
    await logActivity(`${newVendor.name} registration initiated — pending review`, 'bg-blue-500');

    setShowVendorModal(false);
    setNewVendor({ name: '', category: '', status: 'Onboarding' });
  };

  const handleSuggestCategory = async (e) => {
    e.preventDefault();
    if (!newVendor.name) return;
    setIsSuggestingCategory(true);
    const suggestedCategory = await generateContent(`You are an AI procurement assistant. I am adding a new vendor named "${newVendor.name}" to our system. Based solely on the company name, suggest a short, standard procurement category (e.g., IT Hardware, Facilities, Logistics, Software Services). Return ONLY the category name.`);
    setNewVendor(prev => ({ ...prev, category: suggestedCategory }));
    setIsSuggestingCategory(false);
  };

  const handleDraftEmail = async (po) => {
    setEmailModalConfig({ isOpen: true, po, content: '', isLoading: true });
    const draftedEmail = await generateContent(`Draft a concise email to the vendor "${po.vendor}". Purpose: Sending Purchase Order ${po.id}. Amount: ${po.amount}. Items: ${po.items}. Status: ${po.status}. Ask them to confirm receipt and delivery timeline. Sign off as "Procurement Team".`);
    setEmailModalConfig({ isOpen: true, po, content: draftedEmail, isLoading: false });
  };

  if (!user) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /></div>;
  }

  return (
    <div className="min-h-screen bg-[#FDFDFD] font-sans text-slate-800 relative pb-10">
      
      {/* ROLE SWITCHER TOP BAR */}
      <div className="bg-slate-900 text-white px-4 md:px-8 py-3 mb-6 flex justify-between items-center sticky top-0 z-40 shadow-md">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-300 hidden sm:inline">Viewing as Role:</span>
          <select 
            value={currentRole} 
            onChange={(e) => setCurrentRole(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-white text-sm font-medium rounded-md px-3 py-1.5 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="Admin">Admin (All Access)</option>
            <option value="Production">Production (Source Vendors)</option>
            <option value="Finance">Finance (Send POs)</option>
            <option value="Project HOD">Project HOD (Approvals)</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
          <span className="text-xs text-slate-400 font-medium">Cloud Connected</span>
        </div>
      </div>

      <div className="px-4 md:px-8 max-w-6xl mx-auto space-y-8">
        
        {/* TOP METRICS */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {metrics.map((metric) => (
            <div key={metric.id} className="bg-[#F8F7F4] rounded-xl p-5 border border-stone-100 shadow-sm transition-all hover:shadow-md">
              <h3 className="text-sm font-medium text-slate-600 mb-2">{metric.title}</h3>
              <p className="text-3xl font-semibold mb-1">{metric.value}{metric.isPercent ? '%' : ''}</p>
              <p className="text-xs text-slate-500">{metric.subtext}</p>
            </div>
          ))}
        </section>

        {/* PIPELINE STAGES */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Pipeline Stages</h2>
            {activeStage && (
              <button onClick={() => setActiveStage(null)} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                Clear Filter
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {pipelineStagesConfig.map((stage, index) => {
              const isActive = activeStage === stage.name;
              const count = getStageCount(stage.name);
              return (
              <div 
                key={index} 
                onClick={() => setActiveStage(isActive ? null : stage.name)}
                className={`bg-white rounded-xl p-4 border shadow-sm transition-all cursor-pointer hover:-translate-y-0.5 ${isActive ? 'border-blue-500 ring-1 ring-blue-500 shadow-md' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <h3 className="text-sm font-semibold text-slate-800 mb-2">{stage.name}</h3>
                <p className={`text-2xl font-bold mb-4 text-slate-700`}>{count}</p>
                <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                  <div className={`h-full ${stage.color} ${stage.barWidth} rounded-full`}></div>
                </div>
              </div>
            )})}
          </div>
        </section>

        {/* VENDORS & RECENT POS */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* VENDORS PANEL */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-sm font-bold text-slate-600 uppercase tracking-wider">Vendors</h2>
              {canAddVendor && (
                <button 
                  onClick={() => setShowVendorModal(true)}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-slate-700 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <Plus className="w-4 h-4" /> Add Vendor
                </button>
              )}
            </div>
            <div className="space-y-0">
              {displayVendors.length === 0 && (
                <div className="py-10 flex flex-col items-center justify-center text-center">
                  <div className="bg-gray-50 p-3 rounded-full mb-3"><Loader2 className="w-6 h-6 text-gray-400" /></div>
                  <p className="text-sm text-slate-500 font-medium">Your vendor list is empty.</p>
                  <p className="text-xs text-slate-400 mt-1">Click "Add Vendor" to sync your first vendor to the cloud!</p>
                </div>
              )}
              {displayVendors.map((vendor, index) => (
                <div key={vendor.firebaseId} className={`flex items-center justify-between py-4 ${index !== displayVendors.length - 1 ? 'border-b border-gray-100' : ''}`}>
                  <div className="flex items-center gap-4">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold ${vendor.avatarColor}`}>
                      {vendor.initials}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{vendor.name}</h4>
                      <p className="text-xs text-slate-500">
                        {vendor.category}
                        {vendor.status === 'Active' && vendor.approvedBy && (
                          <span className="text-emerald-600 font-medium"> • Approved by {vendor.approvedBy}</span>
                        )}
                      </p>
                    </div>
                  </div>
                  {(() => {
                    const isHOD = currentRole === 'Project HOD';
                    const isProduction = currentRole === 'Production';
                    const isAdmin = currentRole === 'Admin';
                    const canEdit = isAdmin || (isProduction && vendor.status !== 'Active') || (isHOD && ['In review', 'Active'].includes(vendor.status));
                    
                    if (!canEdit) {
                      return (
                        <span className={`px-2.5 py-1 text-[11px] font-semibold rounded-full text-center ${vendor.statusColor}`}>
                          {vendor.status}
                        </span>
                      );
                    }

                    return (
                      <select 
                        value={vendor.status}
                        onChange={(e) => handleUpdateVendorStatus(vendor.firebaseId, vendor.name, e.target.value)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-full cursor-pointer outline-none appearance-none text-center ${vendor.statusColor}`}
                      >
                        {(isAdmin || isProduction) && <option value="Onboarding">Onboarding</option>}
                        {(isAdmin || isProduction) && <option value="Pending docs">Pending docs</option>}
                        {(isAdmin || isProduction || isHOD) && <option value="In review">In review</option>}
                        {(isAdmin || isHOD) && <option value="Active">Active</option>}
                      </select>
                    );
                  })()}
                </div>
              ))}
            </div>
          </div>

          {/* RECENT POS PANEL */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-sm font-bold text-slate-600 uppercase tracking-wider">Recent POs</h2>
              {canCreatePO && (
                <button 
                  onClick={() => setShowPOModal(true)}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
                >
                  <Plus className="w-4 h-4" /> Create PO
                </button>
              )}
            </div>
            <div className="space-y-0">
              {displayPOs.length === 0 && (
                <div className="py-10 flex flex-col items-center justify-center text-center">
                  <div className="bg-gray-50 p-3 rounded-full mb-3"><Loader2 className="w-6 h-6 text-gray-400" /></div>
                  <p className="text-sm text-slate-500 font-medium">No purchase orders found.</p>
                  <p className="text-xs text-slate-400 mt-1">Create a PO and watch it sync across all devices.</p>
                </div>
              )}
              {displayPOs.map((po, index) => (
                <div key={po.firebaseId} className={`flex items-center justify-between py-4 ${index !== displayPOs.length - 1 ? 'border-b border-gray-100' : ''}`}>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{po.id}</h4>
                    <p className="text-xs text-slate-500 mb-0.5">
                      {po.vendor}
                      {po.status === 'Approved' && po.approvedBy && (
                        <span className="text-emerald-600 font-medium"> • Approved by {po.approvedBy}</span>
                      )}
                    </p>
                    {po.items && <p className="text-[11px] text-slate-400 line-clamp-1">{po.items}</p>}
                  </div>
                  
                  <div className="text-right shrink-0 ml-4 flex items-center justify-end gap-3">
                    <button 
                      onClick={() => handleDraftEmail(po)}
                      className="text-slate-400 hover:text-blue-600 transition-colors"
                      title="✨ Draft Email to Vendor"
                    >
                      <Mail className="w-4 h-4" />
                    </button>
                    <div>
                      <p className="text-sm font-bold text-slate-900">{po.amount}</p>
                      {(() => {
                        const isHOD = currentRole === 'Project HOD';
                        const isFinance = currentRole === 'Finance';
                        const isAdmin = currentRole === 'Admin';
                        const canEdit = isAdmin || isFinance || (isHOD && ['In review', 'Approved'].includes(po.status));
                        
                        if (!canEdit) {
                          return (
                            <span className={`inline-block mt-1 px-2 py-0.5 text-[11px] font-semibold rounded-full text-right ${po.statusColor}`}>
                              {po.status}
                            </span>
                          );
                        }

                        return (
                          <select 
                            value={po.status}
                            onChange={(e) => handleUpdatePOStatus(po.firebaseId, po.id, e.target.value)}
                            className={`inline-block mt-1 px-2 py-0.5 text-[11px] font-semibold rounded-full cursor-pointer outline-none appearance-none text-right ${po.statusColor}`}
                          >
                            {(isAdmin || isFinance) && <option value="Draft">Draft</option>}
                            {(isAdmin || isFinance) && <option value="Pending">Pending</option>}
                            {(isAdmin || isFinance || isHOD) && <option value="In review">In review</option>}
                            {(isAdmin || isHOD) && <option value="Approved">Approved</option>}
                            {(isAdmin || isFinance) && <option value="Paid">Paid</option>}
                          </select>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </section>

        {/* RECENT ACTIVITY */}
        <section className="bg-white border border-gray-200 rounded-xl shadow-sm p-6 relative">
          <h2 className="text-sm font-bold text-slate-600 uppercase tracking-wider mb-6">Live Activity Log</h2>
          <div className="space-y-0">
            {activities.length === 0 && <p className="text-sm text-slate-500 pb-2">Waiting for new activity...</p>}
            {activities.map((activity, index) => (
              <div key={activity.firebaseId} className={`flex items-start gap-4 py-4 ${index !== activities.length - 1 ? 'border-b border-gray-100' : ''} animate-in fade-in slide-in-from-top-2 duration-500`}>
                <div className={`mt-1.5 w-2 h-2 rounded-full ${activity.dotColor} shrink-0`}></div>
                <div>
                  <p className="text-sm text-slate-800 font-medium">{activity.text}</p>
                  <p className="text-xs text-slate-500 mt-1">{activity.time}</p>
                </div>
              </div>
            ))}
          </div>
          
          <div className="absolute -bottom-4 left-1/2 transform -translate-x-1/2 bg-white border border-gray-200 rounded-full p-2 shadow-sm cursor-pointer hover:bg-gray-50 transition-colors">
            <ArrowDown className="w-5 h-5 text-gray-500" />
          </div>
        </section>
      </div>

      {/* --- MODALS --- */}
      
      {/* Create PO Modal */}
      {showPOModal && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold text-slate-800">Create New PO</h2>
              <button onClick={() => setShowPOModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddPO} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Vendor</label>
                <select 
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  value={newPO.vendor}
                  onChange={(e) => setNewPO({...newPO, vendor: e.target.value})}
                  required
                >
                  <option value="">Select a vendor...</option>
                  {vendors.map(v => <option key={v.firebaseId} value={v.name}>{v.name}</option>)}
                </select>
                {vendors.length === 0 && <p className="text-xs text-red-500 mt-1">Please add a vendor first!</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Amount (₹)</label>
                <input 
                  type="number"
                  placeholder="e.g. 150000"
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  value={newPO.amount}
                  onChange={(e) => setNewPO({...newPO, amount: e.target.value})}
                  required
                />
              </div>
              <div className="flex gap-4">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Item / Service</label>
                  <select 
                    className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    value={newPO.item}
                    onChange={(e) => setNewPO({...newPO, item: e.target.value})}
                    required
                  >
                    <option value="">Select an item...</option>
                    {catalogItems.map(catalogItem => <option key={catalogItem} value={catalogItem}>{catalogItem}</option>)}
                  </select>
                </div>
                <div className="w-24">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Qty</label>
                  <input 
                    type="number"
                    min="1"
                    className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    value={newPO.quantity}
                    onChange={(e) => setNewPO({...newPO, quantity: e.target.value})}
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                <select 
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  value={newPO.status}
                  onChange={(e) => setNewPO({...newPO, status: e.target.value})}
                >
                  <option value="Draft">Draft</option>
                  <option value="Pending">Pending</option>
                  <option value="In review">In review</option>
                  <option value="Approved">Approved</option>
                </select>
              </div>
              <button type="submit" disabled={vendors.length === 0} className="w-full bg-slate-800 text-white font-medium rounded-lg p-2.5 mt-2 hover:bg-slate-700 transition-colors disabled:opacity-50">
                Save Purchase Order to Cloud
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Vendor Modal */}
      {showVendorModal && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold text-slate-800">Add New Vendor</h2>
              <button onClick={() => setShowVendorModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddVendor} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Vendor Name</label>
                <input 
                  type="text"
                  placeholder="e.g. Acme Corp"
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  value={newVendor.name}
                  onChange={(e) => setNewVendor({...newVendor, name: e.target.value})}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                <div className="flex gap-2">
                  <input 
                    type="text"
                    placeholder="e.g. Software Services"
                    className="flex-1 border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    value={newVendor.category}
                    onChange={(e) => setNewVendor({...newVendor, category: e.target.value})}
                    required
                  />
                  <button 
                    type="button"
                    onClick={handleSuggestCategory}
                    disabled={!newVendor.name || isSuggestingCategory}
                    className="flex items-center gap-1 bg-indigo-50 text-indigo-600 border border-indigo-100 hover:bg-indigo-100 px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    {isSuggestingCategory ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Auto-fill
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">Type name, then ✨ Auto-fill to let Gemini predict category</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                <select 
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  value={newVendor.status}
                  onChange={(e) => setNewVendor({...newVendor, status: e.target.value})}
                >
                  <option value="Onboarding">Onboarding</option>
                  <option value="Pending docs">Pending docs</option>
                  <option value="In review">In review</option>
                  <option value="Active">Active</option>
                </select>
              </div>
              <button type="submit" className="w-full bg-slate-800 text-white font-medium rounded-lg p-2.5 mt-4 hover:bg-slate-700 transition-colors">
                Register Vendor in Cloud
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Approval Modal */}
      {approvalConfig.isOpen && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-bold text-slate-800">Confirm Approval</h2>
              <button 
                onClick={() => setApprovalConfig({ isOpen: false, type: '', id: '', firebaseId: '', targetStatus: '' })} 
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={confirmApproval} className="space-y-4">
              <p className="text-sm text-slate-600 mb-4">
                You are marking {approvalConfig.type === 'vendor' ? 'vendor ' : 'PO ' }
                <span className="font-bold text-slate-800">{approvalConfig.id}</span> as {approvalConfig.targetStatus}.
              </p>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Approved By</label>
                <select 
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  value={selectedApprover}
                  onChange={(e) => setSelectedApprover(e.target.value)}
                  required
                >
                  {approversList.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                  <option value="other">+ Add new approver...</option>
                </select>
              </div>

              {selectedApprover === 'other' && (
                <div className="animate-in fade-in slide-in-from-top-1 duration-200">
                  <input
                    type="text"
                    placeholder="Enter approver name (e.g. John D.)"
                    className="w-full border border-gray-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                    value={customApprover}
                    onChange={(e) => setCustomApprover(e.target.value)}
                    required
                  />
                </div>
              )}
              
              <button type="submit" className="w-full bg-emerald-600 text-white font-medium rounded-lg p-2.5 mt-2 hover:bg-emerald-700 transition-colors">
                Confirm & Approve
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Gemini AI Email Drafter Modal */}
      {emailModalConfig.isOpen && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-4 border-b border-gray-100 pb-4">
              <div className="flex items-center gap-2 text-indigo-600">
                <Sparkles className="w-5 h-5" />
                <h2 className="text-lg font-bold text-slate-800">Draft Email with Gemini</h2>
              </div>
              <button 
                onClick={() => setEmailModalConfig({ isOpen: false, po: null, content: '', isLoading: false })} 
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="py-2">
              <p className="text-xs text-slate-500 mb-3">
                Drafting email to <span className="font-semibold text-slate-700">{emailModalConfig.po?.vendor}</span> regarding {emailModalConfig.po?.id}.
              </p>
              
              {emailModalConfig.isLoading ? (
                <div className="h-48 bg-slate-50 rounded-lg border border-dashed border-slate-200 flex flex-col items-center justify-center text-slate-400 gap-3">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                  <p className="text-sm">Gemini AI is writing your email...</p>
                </div>
              ) : (
                <textarea 
                  className="w-full h-48 border border-gray-200 rounded-lg p-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none resize-none leading-relaxed"
                  value={emailModalConfig.content}
                  onChange={(e) => setEmailModalConfig({...emailModalConfig, content: e.target.value})}
                />
              )}
            </div>
            
            <div className="flex justify-end gap-3 mt-4 pt-4 border-t border-gray-100">
              <button 
                onClick={() => setEmailModalConfig({ isOpen: false, po: null, content: '', isLoading: false })}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button 
                disabled={emailModalConfig.isLoading}
                className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50"
              >
                <Mail className="w-4 h-4" />
                Copy to Clipboard & Open Client
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}