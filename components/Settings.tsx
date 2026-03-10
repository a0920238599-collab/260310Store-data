import React, { useState, useEffect } from 'react';
import { OzonCredentials } from '../types';
import { Key, Save, Lock, Info, Users, AlertCircle, Radio, Check, Loader2, Globe } from 'lucide-react';
import { getWebhookConfig, setWebhookConfig } from '../services/ozonService';

interface SettingsProps {
  onSave: (creds: OzonCredentials[]) => void;
  initialCreds: OzonCredentials[];
}

const Settings: React.FC<SettingsProps> = ({ onSave, initialCreds }) => {
  // Format initial creds into a string for the textarea
  const initialText = initialCreds.map(c => `${c.clientId} ${c.apiKey}`).join('\n');
  const [bulkInput, setBulkInput] = useState(initialText);
  const [parsedCount, setParsedCount] = useState(initialCreds.length);

  // Webhook State
  const [activeStoreId, setActiveStoreId] = useState<string>('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [webhookSaving, setWebhookSaving] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState<{type: 'success' | 'error', text: string} | null>(null);

  useEffect(() => {
    if (initialCreds.length > 0 && !activeStoreId) {
        setActiveStoreId(initialCreds[0].clientId);
    }
  }, [initialCreds]);

  // Fetch webhook when store changes
  useEffect(() => {
    const fetchConfig = async () => {
        setWebhookMsg(null);
        setWebhookUrl('');
        if (!activeStoreId) return;

        const cred = initialCreds.find(c => c.clientId === activeStoreId);
        if (!cred) return;
        
        setWebhookLoading(true);
        try {
            const url = await getWebhookConfig(cred);
            setWebhookUrl(url);
        } catch (e) {
            console.error(e);
        } finally {
            setWebhookLoading(false);
        }
    }
    fetchConfig();
  }, [activeStoreId, initialCreds]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    setBulkInput(text);
    
    // Preview parse count
    const lines = text.split('\n').filter(line => line.trim() !== '');
    setParsedCount(lines.length);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Parse Logic
    const newCreds: OzonCredentials[] = [];
    const lines = bulkInput.split('\n');
    
    lines.forEach(line => {
      // Split by comma, tab, or space
      // Also clean up any quotes that might have been copied from Excel/CSV (e.g. "12345")
      const cleanLine = line.replace(/['"]/g, ''); 
      const parts = cleanLine.trim().split(/[\s,\t]+/);
      
      // We expect at least two parts: ID and Key
      if (parts.length >= 2) {
        const clientId = parts[0].trim();
        const apiKey = parts[1].trim();
        if (clientId && apiKey) {
          newCreds.push({ clientId, apiKey });
        }
      }
    });

    if (newCreds.length === 0 && bulkInput.trim() !== '') {
      alert("无法识别数据格式，请确保每行包含 Client ID 和 API Key。");
      return;
    }

    onSave(newCreds);
  };

  const handleSaveWebhook = async () => {
      setWebhookMsg(null);
      if (!webhookUrl) {
          setWebhookMsg({ type: 'error', text: '请输入 URL' });
          return;
      }
      if (!webhookUrl.startsWith('http')) {
          setWebhookMsg({ type: 'error', text: 'URL 必须以 http:// 或 https:// 开头' });
          return;
      }

      const cred = initialCreds.find(c => c.clientId === activeStoreId);
      if (!cred) return;

      setWebhookSaving(true);
      try {
          await setWebhookConfig(cred, webhookUrl);
          setWebhookMsg({ type: 'success', text: '配置已更新！Ozon 将向该地址推送订单变更通知。' });
      } catch (e: any) {
          setWebhookMsg({ type: 'error', text: e.message || '更新失败' });
      } finally {
          setWebhookSaving(false);
      }
  };

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-8">
      
      {/* API Configuration */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
        <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
            <div className="bg-blue-100 p-2 rounded-lg text-blue-600">
                <Users size={20} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">多店铺管理</h2>
              <p className="text-sm text-slate-500">支持批量导入，系统将自动汇总所有店铺数据</p>
            </div>
        </div>
        
        <form onSubmit={handleSubmit} className="space-y-6">
          
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              批量导入凭证 (Client ID 和 API Key)
            </label>
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 mb-2 text-sm text-slate-600">
              <p className="mb-2 font-semibold flex items-center gap-1"><Info size={14}/> 使用说明：</p>
              <ul className="list-disc list-inside space-y-1 ml-1 text-xs">
                <li>请直接粘贴两列数据（例如从Excel复制）。</li>
                <li>第一列为 <strong>Client ID</strong>，第二列为 <strong>API Key</strong>。</li>
                <li>系统会自动检测并忽略无法连接的店铺。</li>
              </ul>
            </div>
            
            <textarea
              value={bulkInput}
              onChange={handleInputChange}
              rows={5}
              className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all font-mono text-sm leading-relaxed"
              placeholder={`123456  xxxxx-xxxx-xxxx-xxxx\n234567  yyyyy-yyyy-yyyy-yyyy`}
            />
            
            <div className="flex justify-between items-center mt-2">
               <span className="text-xs text-slate-500 flex items-center gap-1">
                 <Lock size={12}/> 数据仅保存在本地浏览器，安全无忧
               </span>
               <span className={`text-sm font-medium ${parsedCount > 0 ? 'text-green-600' : 'text-slate-400'}`}>
                 已识别 {parsedCount} 个店铺
               </span>
            </div>
          </div>

          <button
            type="submit"
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <Save size={18} />
            保存并抓取所有店铺数据
          </button>
        </form>
      </div>

      {/* Notification URL Config */}
      {initialCreds.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
                <div className="bg-purple-100 p-2 rounded-lg text-purple-600">
                    <Globe size={20} />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-slate-800">通知回调 (Webhook) 配置</h2>
                    <p className="text-sm text-slate-500">配置服务器地址以接收 Ozon 的实时订单推送 (POSTING_NEW 等事件)</p>
                </div>
            </div>

            <div className="space-y-6">
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">选择店铺</label>
                    <div className="flex flex-wrap gap-2">
                        {initialCreds.map(cred => (
                            <button
                                key={cred.clientId}
                                onClick={() => setActiveStoreId(cred.clientId)}
                                className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors flex flex-col items-start ${
                                    activeStoreId === cred.clientId
                                    ? 'bg-purple-50 border-purple-200 text-purple-700'
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                            >
                                <span>店铺 {cred.clientId}</span>
                                {cred.email && <span className="text-xs opacity-70">{cred.email}</span>}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">
                        Webhook URL (回调地址)
                    </label>
                    <div className="relative">
                        <input
                            type="text"
                            value={webhookUrl}
                            onChange={(e) => setWebhookUrl(e.target.value)}
                            disabled={webhookLoading}
                            placeholder="https://your-server.com/api/ozon/webhook"
                            className="w-full pl-4 pr-10 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
                        />
                        {webhookLoading && (
                            <div className="absolute right-3 top-2.5">
                                <Loader2 size={18} className="animate-spin text-slate-400" />
                            </div>
                        )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                        * Ozon 将向此地址发送 POST 请求。请确保该地址公网可访问。
                    </p>
                </div>

                {webhookMsg && (
                    <div className={`p-3 rounded-lg text-sm flex items-center gap-2 ${
                        webhookMsg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                    }`}>
                        {webhookMsg.type === 'success' ? <Check size={16}/> : <AlertCircle size={16}/>}
                        {webhookMsg.text}
                    </div>
                )}

                <button
                    onClick={handleSaveWebhook}
                    disabled={webhookLoading || webhookSaving || !activeStoreId}
                    className="w-full bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-medium py-2 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                    {webhookSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                    更新当前店铺 Webhook 配置
                </button>
            </div>
        </div>
      )}
    </div>
  );
};

export default Settings;